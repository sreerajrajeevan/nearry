import XCTest
import UIKit

final class StoreScreenshots: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: "com.nearry.app")
    var lane: String { ProcessInfo.processInfo.environment["NEARRY_TEST_LANE"] ?? "personal" }
    func element(_ label: String) -> XCUIElement {
        return app.buttons.matching(NSPredicate(format: "label == %@ OR identifier == %@ OR label ENDSWITH %@", label, label, " " + label)).firstMatch
    }
    func tap(_ label: String, scroll: Bool = false) {
        if scroll {
            for _ in 0..<7 {
                let current = element(label)
                if current.exists && current.isHittable { break }
                app.swipeUp()
            }
        }
        let e = element(label)
        XCTAssertTrue(e.waitForExistence(timeout: 15), "Missing control: " + label)
        XCTAssertTrue(e.isHittable, "Control is hidden: " + label)
        e.tap()
    }
    func shot(_ name: String) throws {
        let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first!
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try app.screenshot().pngRepresentation.write(to: dir.appendingPathComponent(lane + "-" + name + ".png"))
        print("CHECKPOINT " + lane + " " + name)
    }
    func healthy() {
        XCTAssertTrue(app.exists, "App unexpectedly closed")
        XCTAssertFalse(app.staticTexts["Something went wrong"].exists, "Error boundary appeared")
    }
    func back() { tap("Back"); healthy() }
    override func tearDownWithError() throws {
        if testRun?.hasSucceeded == false { try? shot("failure") }
    }
    func login() throws {
        guard let password = ProcessInfo.processInfo.environment["NEARRY_TEST_PASSWORD"], !password.isEmpty else {
            XCTFail("Missing restricted review credential"); return
        }
        app.launch()
        XCTAssertTrue(element("Already have an account? Log in").waitForExistence(timeout: 60), "Welcome did not appear")
        try shot("01-welcome")
        tap("Already have an account? Log in", scroll: true)
        app.swipeUp()
        tap(lane == "business" ? "Business" : "Personal", scroll: true)
        let email = app.textFields["Email"].firstMatch
        XCTAssertTrue(email.waitForExistence(timeout: 20), "Email sign-in missing")
        email.tap()
        email.typeText("nearry.play." + lane + "@example.invalid")
        tap("Continue with email", scroll: true)
        let secure = app.secureTextFields["Password"].firstMatch
        XCTAssertTrue(secure.waitForExistence(timeout: 20), "Reviewer password form missing")
        secure.tap()
        secure.typeText(password)
        tap("Sign in", scroll: true)
        XCTAssertTrue(element(lane == "business" ? "Dashboard" : "Discover").waitForExistence(timeout: 60), "Sign-in did not reach account home")
        Thread.sleep(forTimeInterval: 3)
        healthy()
        try shot("02-home")
    }
    func safetyScreens() throws {
        tap("Safety & privacy", scroll: true)
        try shot("safety")
        tap("Blocked people", scroll: true)
        healthy(); try shot("blocked"); back()
        tap("Your reports", scroll: true)
        healthy(); try shot("reports"); back()
        tap("Privacy policy", scroll: true)
        healthy(); try shot("privacy"); back()
        tap("Delete my account", scroll: true)
        XCTAssertTrue(app.staticTexts["Delete your account"].waitForExistence(timeout: 10))
        let delete = element("Permanently delete my account")
        for _ in 0..<5 { if delete.exists { break }; app.swipeUp() }
        XCTAssertTrue(delete.exists, "Account deletion confirmation is missing")
        XCTAssertFalse(delete.isEnabled, "Deletion should require explicit confirmation")
        try shot("deletion-confirmation-only")
        back(); back()
    }
    func testAccountFlow() throws {
        continueAfterFailure = false
        print("SIMULATOR_REDUCE_MOTION " + String(UIAccessibility.isReduceMotionEnabled))
        try login()
        if lane == "business" {
            tap("Bookings"); healthy(); try shot("03-bookings")
            tap("Messages"); healthy(); try shot("04-messages")
            tap("Business"); healthy(); try shot("05-profile")
            tap("My offers", scroll: true); healthy(); try shot("06-offers"); back()
            try safetyScreens()
            tap("Dashboard")
            tap("Create Offer")
            healthy(); try shot("07-create-offer")
            let title = app.textFields["Title"].firstMatch
            for _ in 0..<5 { if title.exists { break }; app.swipeUp() }
            XCTAssertTrue(title.waitForExistence(timeout: 20), "Verified reviewer business cannot open offer editor")
        } else {
            tap("My plans"); healthy(); try shot("03-my-plans")
            tap("Chats"); healthy(); try shot("04-chats")
            tap("Profile"); healthy(); try shot("05-profile")
            tap("Edit profile", scroll: true)
            XCTAssertTrue(app.textFields["Your name"].waitForExistence(timeout: 10))
            XCTAssertFalse(app.textFields["Gender"].exists)
            XCTAssertFalse(app.textFields["Age"].exists)
            try shot("06-edit-profile"); back()
            try safetyScreens()
            tap("Create")
            let title = app.textFields["Title"].firstMatch
            for _ in 0..<5 { if title.exists && title.isHittable { break }; app.swipeUp() }
            XCTAssertTrue(title.waitForExistence(timeout: 20), "Completed reviewer profile cannot create plans")
            title.tap(); title.typeText("Simulator check - not published")
            XCTAssertEqual(title.value as? String, "Simulator check - not published", "Title appended unwanted starter text")
            app.swipeUp()
            try shot("07-plan-editor-keyboard")
        }
        healthy()
        print("FLOW_COMPLETE " + lane + " (no content published, no accounts deleted)")
    }
}
