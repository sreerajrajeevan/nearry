require 'xcodeproj'
base = File.expand_path(__dir__)
project = Xcodeproj::Project.new(File.join(base, 'NearryCapture.xcodeproj'))
host = project.new_target(:application, 'ScreenshotHost', :ios, '15.1')
tests = project.new_target(:ui_test_bundle, 'ScreenshotTests', :ios, '15.1')
[[host, 'Host/AppDelegate.swift'], [tests, 'Tests/StoreScreenshots.swift']].each do |target, path|
  ref = project.main_group.new_file(path)
  target.source_build_phase.add_file_reference(ref)
  target.build_configurations.each do |config|
    config.build_settings.merge!({
      'SWIFT_VERSION' => '5.0', 'GENERATE_INFOPLIST_FILE' => 'YES',
      'PRODUCT_BUNDLE_IDENTIFIER' => target == host ? 'com.nearry.screenshotshost' : 'com.nearry.screenshotstests',
      'DEVELOPMENT_TEAM' => 'SZZD8M3846', 'CODE_SIGN_IDENTITY' => '-',
      'TARGETED_DEVICE_FAMILY' => '1', 'IPHONEOS_DEPLOYMENT_TARGET' => '15.1'
    })
    config.build_settings['INFOPLIST_KEY_UILaunchScreen_Generation'] = 'YES' if target == host
    config.build_settings['TEST_TARGET_NAME'] = 'ScreenshotHost' if target == tests
  end
end
tests.add_dependency(host)
project.root_object.attributes['TargetAttributes'] = {tests.uuid => {'TestTargetID' => host.uuid}}
project.save
scheme = Xcodeproj::XCScheme.new
scheme.configure_with_targets(host, tests, launch_target: true)
scheme.test_action.build_configuration = 'Debug'
scheme.save_as(project.path, 'NearryCapture', true)
puts 'Native capture project generated'
