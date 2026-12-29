import XCTest

final class EzraSmokeUITests: XCTestCase {
    func testCordovaWebViewLaunches() {
        let app = XCUIApplication()
        app.launch()

        XCTAssertEqual(app.state, .runningForeground)

        let webView = app.webViews.firstMatch
        XCTAssertTrue(webView.waitForExistence(timeout: 45), "Cordova WKWebView did not appear")

        let screenshot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        screenshot.name = "Ezra app after launch"
        screenshot.lifetime = .keepAlways
        add(screenshot)
    }
}