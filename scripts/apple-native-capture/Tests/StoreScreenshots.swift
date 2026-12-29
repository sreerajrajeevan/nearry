import XCTest
final class StoreScreenshots: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: "com.nearry.app")
    func item(_ label: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "identifier == %@ OR label == %@", label, label)).firstMatch
    }
    func shot(_ name: String) throws {
        let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first!
        try app.screenshot().pngRepresentation.write(to: dir.appendingPathComponent(name + ".png"))
        print("Captured " + name)
    }
    override func tearDownWithError() throws {
        if testRun?.hasSucceeded == false { try? shot("00-failure") }
    }
    func testStoreScreenshots() throws {
        continueAfterFailure = false
        guard let password = ProcessInfo.processInfo.environment["NEARRY_REVIEW_PASSWORD"], !password.isEmpty else {
            XCTFail("Restricted review login is missing"); return
        }
        app.launch()
        let login = item("Already have an account? Log in")
        XCTAssertTrue(login.waitForExistence(timeout: 90), "Welcome screen should open")
        try shot("04-welcome")
        for _ in 0..<3 { if login.isHittable { break }; app.swipeUp() }
        login.tap()
        let personal = app.buttons["Personal"].firstMatch
        XCTAssertTrue(personal.waitForExistence(timeout: 10))
        for _ in 0..<3 { if personal.isHittable { break }; app.swipeUp() }
        personal.tap()
        let email = app.textFields["Email"].firstMatch
        XCTAssertTrue(email.waitForExistence(timeout: 20), "Email sign-in should open")
        email.tap()
        email.typeText("nearry.play.personal@example.invalid\n")
        let secure = app.secureTextFields["Password"].firstMatch
        XCTAssertTrue(secure.waitForExistence(timeout: 20), "Review password form should open")
        secure.tap()
        secure.typeText(password + "\n")
        XCTAssertTrue(item("Discover").waitForExistence(timeout: 90), "Review login should reach discovery")
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for label in ["Don’t Allow", "Don't Allow", "Not Now"] {
            let deny = springboard.alerts.buttons[label].firstMatch
            if deny.exists { deny.tap() }
        }
        Thread.sleep(forTimeInterval: 4)
        try shot("01-discover")
        let plan = app.buttons.matching(NSPredicate(format: "label ENDSWITH %@", "View plan")).firstMatch
        if plan.exists && plan.isHittable {
            plan.tap()
            Thread.sleep(forTimeInterval: 3)
            try shot("02-plan")
            if item("Back").exists { item("Back").tap() }
        }
        let create = item("Create")
        XCTAssertTrue(create.waitForExistence(timeout: 15), "Create tab should remain accessible")
        create.tap()
        Thread.sleep(forTimeInterval: 3)
        try shot("03-create")
    }
}
