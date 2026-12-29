import XCTest

final class EzraSmokeUITests: XCTestCase {
    private let app = XCUIApplication()

    override func tearDownWithError() throws {
        let screenshot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        screenshot.name = "Ezra app screen"
        screenshot.lifetime = .keepAlways
        add(screenshot)

        let hierarchy = XCTAttachment(string: app.debugDescription)
        hierarchy.name = "Ezra accessibility hierarchy"
        hierarchy.lifetime = .keepAlways
        add(hierarchy)
        try super.tearDownWithError()
    }

    func testCordovaWebViewLaunches() {
        app.launch()

        let webView = app.webViews.firstMatch
        guard app.state == .runningForeground, webView.waitForExistence(timeout: 45) else {
            XCTFail("Cordova WKWebView did not appear in the foreground")
            return
        }
        print("EZRA_SMOKE_PASS startup")
    }

    func testFirstLaunchReachesPrivacyOptions() {
        app.launchArguments += ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()

        let webView = app.webViews.firstMatch
        XCTAssertTrue(webView.waitForExistence(timeout: 45), "Cordova WKWebView did not appear")

        let privacyTitle = webView.staticTexts.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "Confirm data privacy options")
        ).firstMatch
        guard privacyTitle.waitForExistence(timeout: 300) else {
            XCTFail("First-run privacy options did not appear after startup")
            return
        }
        XCTAssertEqual(app.state, .runningForeground, "App left the foreground during startup")

        let crashReports = webView.switches["Send error reports"].firstMatch
        guard crashReports.waitForExistence(timeout: 15) else {
            XCTFail("Error reporting checkbox was not accessible")
            return
        }
        for _ in 0..<4 where !crashReports.isHittable {
            webView.swipeUp()
        }
        let initiallyChecked = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "value == %@", "1"), object: crashReports
        )
        guard crashReports.isHittable, XCTWaiter.wait(for: [initiallyChecked], timeout: 15) == .completed else {
            XCTFail("Expected the error reporting checkbox to be visible and enabled by default")
            return
        }
        crashReports.tap()
        let unchecked = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "value == %@", "0"), object: crashReports
        )
        guard XCTWaiter.wait(for: [unchecked], timeout: 15) == .completed else {
            XCTFail("Error reporting checkbox did not turn off")
            return
        }

        let confirm = webView.buttons["Ok"].firstMatch
        for _ in 0..<4 where !confirm.isHittable {
            webView.swipeUp()
        }
        guard confirm.waitForExistence(timeout: 15), confirm.isHittable else {
            XCTFail("Privacy confirmation button was not accessible")
            return
        }
        confirm.tap()

        let addTranslations = webView.buttons["Add Bible translations"].firstMatch
        guard addTranslations.waitForExistence(timeout: 120) else {
            XCTFail("Module assistant did not appear after privacy confirmation")
            return
        }
        print("EZRA_SMOKE_PASS privacy-confirmed")

        app.terminate()
        app.launch()
        guard addTranslations.waitForExistence(timeout: 300) else {
            XCTFail("Module assistant did not appear after relaunch")
            return
        }
        guard !privacyTitle.exists, app.state == .runningForeground else {
            XCTFail("Privacy options reappeared or the app left the foreground after relaunch")
            return
        }
        print("EZRA_SMOKE_PASS privacy-relaunch")

        guard addTranslations.isHittable else {
            XCTFail("Add Bible translations button was not hittable")
            return
        }
        addTranslations.tap()
        let languagePrompt = webView.staticTexts.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "Please choose at least one of the following languages")
        ).firstMatch
        guard languagePrompt.waitForExistence(timeout: 30) else {
            XCTFail("Module language selection did not appear")
            return
        }

        let english = webView.switches.matching(
            NSPredicate(format: "label BEGINSWITH[c] %@", "English")
        ).firstMatch
        guard english.waitForExistence(timeout: 300) else {
            XCTFail("English was not available after the repository catalog update")
            return
        }
        for _ in 0..<4 where !english.isHittable {
            webView.swipeUp()
        }
        guard english.isHittable else {
            XCTFail("English language switch was not hittable")
            return
        }
        if (english.value as? String) != "1" {
            english.tap()
        }
        let selected = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "value == %@", "1"), object: english
        )
        guard XCTWaiter.wait(for: [selected], timeout: 15) == .completed else {
            XCTFail("English language was not selected")
            return
        }

        let next = webView.menuItems["Next"].firstMatch
        guard next.waitForExistence(timeout: 15), next.isHittable else {
            XCTFail("Module assistant Next control was not hittable")
            return
        }
        next.tap()
        let repositoryPrompt = webView.staticTexts.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "Select at least one of the following SWORD repositories")
        ).firstMatch
        guard repositoryPrompt.waitForExistence(timeout: 60) else {
            XCTFail("Module repository selection did not appear")
            return
        }

        let crossWire = webView.switches.matching(
            NSPredicate(format: "label MATCHES %@", "CrossWire \\([0-9]+\\)")
        ).firstMatch
        guard crossWire.waitForExistence(timeout: 120), crossWire.isHittable else {
            XCTFail("CrossWire repository switch was not accessible")
            return
        }
        if (crossWire.value as? String) != "1" {
            crossWire.tap()
        }
        let repositorySelected = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "value == %@", "1"), object: crossWire
        )
        guard XCTWaiter.wait(for: [repositorySelected], timeout: 15) == .completed else {
            XCTFail("CrossWire repository was not selected")
            return
        }
        guard next.isHittable else {
            XCTFail("Module assistant Next control was not hittable on the repository page")
            return
        }
        next.tap()
        let modulePrompt = webView.staticTexts.matching(
            NSPredicate(format: "label BEGINSWITH[c] %@ AND label CONTAINS[c] %@", "Please choose", "to install")
        ).firstMatch
        XCTAssertTrue(modulePrompt.waitForExistence(timeout: 60), "Module selection did not appear")
    }
}