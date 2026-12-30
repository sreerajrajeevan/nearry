import json, os, pathlib, plistlib, re, shutil, signal, subprocess, sys, time

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / 'ios-flow-results'
OUT.mkdir(exist_ok=True)
PASSWORDS = [os.environ.get('NEARRY_SCREENSHOT_REVIEW_PASSWORD', ''), os.environ.get('NEARRY_BUSINESS_REVIEW_PASSWORD', '')]

def sanitized(text):
    for value in PASSWORDS:
        if value:
            text = text.replace(value, '[private]')
    return re.sub(r'(?im)^.*Type .*into.*$', '[private text input]', text)

def run(args, timeout=180, name='command', private=False):
    log_path = pathlib.Path('/tmp') / ('nearry-flow-' + name + '.log')
    with log_path.open('w') as log:
        process = subprocess.Popen(args, cwd=ROOT, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
        deadline = time.monotonic() + timeout
        completed_at = None
        conclusion = None
        while process.poll() is None:
            if name.endswith('-ui'):
                current = log_path.read_text(errors='replace')
                if '** TEST EXECUTE FAILED **' in current:
                    conclusion = 65
                elif '** TEST EXECUTE SUCCEEDED **' in current:
                    conclusion = 0
                if conclusion is not None and completed_at is None:
                    completed_at = time.monotonic()
            if time.monotonic() >= deadline or (completed_at is not None and time.monotonic() - completed_at > 15):
                os.killpg(process.pid, signal.SIGKILL)
                process.wait()
                break
            time.sleep(1)
        result = conclusion if conclusion is not None else (124 if process.returncode == -signal.SIGKILL else process.returncode)
    text = sanitized(log_path.read_text(errors='replace'))
    (OUT / (name + '.log')).write_text(text)
    if result:
        print(text[-6000:])
        print(name + ' failed with status ' + str(result), flush=True)
    return result

def capture(args):
    return subprocess.check_output(args, text=True, cwd=ROOT).strip()

def verify(lane, password):
    if not password:
        return 'missing credential'
    body = pathlib.Path('/tmp/nearry-flow-login.json')
    response = pathlib.Path('/tmp/nearry-flow-session.json')
    body.write_text(json.dumps({'email': 'nearry.play.' + lane + '@example.invalid', 'password': password}))
    body.chmod(0o600)
    status = capture(['curl', '--silent', '--show-error', '--max-time', '40', '-o', str(response), '-w', '%{http_code}', '-H', 'apikey: ' + os.environ['EXPO_PUBLIC_SUPABASE_ANON_KEY'], '-H', 'Content-Type: application/json', '--data-binary', '@' + str(body), os.environ['EXPO_PUBLIC_SUPABASE_URL'] + '/auth/v1/token?grant_type=password'])
    body.unlink(missing_ok=True)
    if status != '200':
        return 'sign-in rejected, HTTP ' + status
    response.chmod(0o600)
    response.unlink(missing_ok=True)
    return 'ready'

results = {lane: {'access': verify(lane, PASSWORDS[i]), 'ui': 'not run'} for i, lane in enumerate(['personal', 'business'])}
print('Reviewer access: ' + json.dumps({k:v['access'] for k,v in results.items()}), flush=True)
if results['personal']['access'] != 'ready':
    (OUT / 'summary.json').write_text(json.dumps(results, indent=2))
    sys.exit(2)

devices = json.loads(capture(['xcrun', 'simctl', 'list', 'devices', 'available', '-j']))['devices']
udid = None
for runtime in sorted(devices, key=lambda r: ('iOS-18-5' not in r, 'iOS-18' not in r, r)):
    if 'iOS' not in runtime:
        continue
    for name in ['iPhone 16 Pro', 'iPhone 16', 'iPhone 15 Pro']:
        found = next((d for d in devices[runtime] if d['name'] == name), None)
        if found:
            udid = found['udid']
            break
    if udid:
        break
if not udid:
    raise RuntimeError('No matching iPhone simulator')

if run(['ruby', 'scripts/ios-flow-audit/generate.rb'], name='generate'):
    sys.exit(3)
project = 'scripts/ios-flow-audit/NearryCapture.xcodeproj'
build = ['xcodebuild', 'build-for-testing', '-project', project, '-scheme', 'NearryCapture', '-configuration', 'Debug', '-sdk', 'iphonesimulator', '-destination', 'id=' + udid, '-derivedDataPath', '/tmp/nearry-flow-runner', '-jobs', '2', 'ONLY_ACTIVE_ARCH=YES', 'CODE_SIGNING_ALLOWED=YES', 'CODE_SIGN_IDENTITY=-', 'CODE_SIGNING_REQUIRED=YES', 'DEVELOPMENT_TEAM=SZZD8M3846']
print('Building only the small UI-test runner; Nearry is reused from cache', flush=True)
if run(build, timeout=240, name='runner-build'):
    sys.exit(3)
print('UI-test runner compiled', flush=True)
run(['xcrun', 'simctl', 'boot', udid], name='boot')
if run(['xcrun', 'simctl', 'bootstatus', udid, '-b'], timeout=300, name='boot-ready'):
    sys.exit(3)
run(['xcrun', 'simctl', 'status_bar', udid, 'override', '--time', '9:41', '--dataNetwork', 'wifi', '--wifiMode', 'active', '--wifiBars', '3', '--batteryState', 'charged', '--batteryLevel', '100'], name='status-bar')
run(['xcrun', 'simctl', 'spawn', udid, 'defaults', 'write', 'com.apple.Accessibility', 'ReduceMotionEnabled', '-bool', 'YES'], name='reduce-motion')
template = next(pathlib.Path('/tmp/nearry-flow-runner/Build/Products').glob('*.xctestrun'))
original = plistlib.loads(template.read_bytes())

try:
    for i, lane in enumerate(['personal', 'business']):
        if results[lane]['access'] != 'ready':
            continue
        print('Starting ' + lane + ' iPhone UI flow', flush=True)
        run(['xcrun', 'simctl', 'terminate', udid, 'com.nearry.app'], name=lane+'-terminate')
        run(['xcrun', 'simctl', 'uninstall', udid, 'com.nearry.app'], name=lane+'-uninstall')
        if run(['xcrun', 'simctl', 'keychain', udid, 'reset'], name=lane+'-keychain-reset'):
            raise RuntimeError('Cannot isolate simulator sign-in state')
        if run(['xcrun', 'simctl', 'install', udid, os.environ['APP']], name=lane+'-install'):
            raise RuntimeError('Cannot install cached app')
        data = plistlib.loads(plistlib.dumps(original))
        def patch(o):
            if isinstance(o, dict):
                if o.get('BlueprintName') == 'ScreenshotTests' or o.get('IsUITestBundle'):
                    o.setdefault('EnvironmentVariables', {}).update({'NEARRY_TEST_LANE':lane, 'NEARRY_TEST_PASSWORD':PASSWORDS[i]})
                for v in list(o.values()):
                    patch(v)
            elif isinstance(o, list):
                for v in o:
                    patch(v)
        patch(data)
        template.write_bytes(plistlib.dumps(data));template.chmod(0o600)
        command = ['xcodebuild', 'test-without-building', '-xctestrun', str(template), '-destination', 'id='+udid, '-parallel-testing-enabled', 'NO', '-test-timeouts-enabled', 'YES', '-default-test-execution-time-allowance', '300', '-maximum-test-execution-time-allowance', '360', '-resultBundlePath', '/tmp/nearry-flow-'+lane+'.xcresult']
        result = run(command, timeout=480, name=lane+'-ui')
        results[lane]['ui'] = 'passed' if result == 0 else 'failed ('+str(result)+')'
        try:
            container = pathlib.Path(capture(['xcrun', 'simctl', 'get_app_container', udid, 'com.nearry.screenshotstests.xctrunner', 'data']))
            for p in (container / 'Documents').glob(lane+'-*.png'):
                shutil.copy2(p, OUT / p.name)
        except subprocess.CalledProcessError:
            pass
        if result:
            run(['xcrun', 'simctl', 'io', udid, 'screenshot', str(OUT / (lane+'-final-failure.png'))], name=lane+'-screenshot')
        (OUT / 'summary.json').write_text(json.dumps(results, indent=2))
finally:
    run(['xcrun', 'simctl', 'shutdown', udid], name='shutdown')
    (OUT / 'summary.json').write_text(json.dumps(results, indent=2))

print(json.dumps(results, indent=2), flush=True)
sys.exit(0 if all(v['ui']=='passed' for v in results.values()) else 1)
