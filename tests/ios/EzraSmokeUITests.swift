import Foundation
import XCTest

final class EzraSmokeUITests: XCTestCase {
    private let app = XCUIApplication()

    private struct SmokeFixture: Decodable {
        struct Annotations: Decodable {
            struct Tag: Decodable {
                let title: String
                let verses: [Int]
            }
            struct Note: Decodable {
                let verse: Int
                let text: String
            }
            let tags: [Tag]
            let notes: [Note]
        }
        let annotationsFixture: Annotations
    }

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

    private func enableDisplayOption(_ name: String, in webView: XCUIElement, optionsButton: XCUIElement, enabled: Bool = true) -> Bool {
        optionsButton.tap()
        let option = webView.switches[name].firstMatch
        guard option.waitForExistence(timeout: 30), option.isHittable else {
            XCTFail("\(name) switch was not accessible")
            return false
        }
        let expected = enabled ? "1" : "0"
        if (option.value as? String) != expected {
            option.tap()
            let menuClosed = XCTNSPredicateExpectation(
                predicate: NSPredicate(format: "exists == NO"), object: option
            )
            guard XCTWaiter.wait(for: [menuClosed], timeout: 30) == .completed else {
                XCTFail("Display options did not close after changing \(name)")
                return false
            }
            optionsButton.tap()
            guard option.waitForExistence(timeout: 30) else {
                XCTFail("\(name) switch did not reappear")
                return false
            }
        }
        guard (option.value as? String) == expected else {
            XCTFail("\(name) did not reach the requested value")
            return false
        }
        let back = webView.buttons.matching(NSPredicate(format: "label ENDSWITH %@", "Back")).firstMatch
        guard back.waitForExistence(timeout: 30), back.isHittable else {
            XCTFail("Display options Back button was not accessible")
            return false
        }
        back.tap()
        let menuClosed = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "exists == NO"), object: option
        )
        guard XCTWaiter.wait(for: [menuClosed], timeout: 30) == .completed else {
            XCTFail("Display options did not close")
            return false
        }
        return true
    }

    private func createFixtureTag(_ fixtureTag: SmokeFixture.Annotations.Tag, in webView: XCUIElement, tagPanel: XCUIElement) -> Bool {
        let newTag = tagPanel.buttons["+"].firstMatch
        guard newTag.waitForExistence(timeout: 30), newTag.isHittable else {
            XCTFail("New tag control was not accessible")
            return false
        }
        newTag.tap()
        let tagDialog = webView.otherElements["New tag, web dialog"].firstMatch
        let tagTitle = tagDialog.textFields.firstMatch
        guard tagDialog.waitForExistence(timeout: 30), tagTitle.waitForExistence(timeout: 30), tagTitle.isHittable else {
            XCTFail("New tag title field was not accessible")
            return false
        }
        tagTitle.tap()
        tagTitle.typeText(fixtureTag.title)
        let create = tagDialog.buttons["Create tag"].firstMatch
        guard create.waitForExistence(timeout: 30), create.isHittable else {
            XCTFail("Create tag button was not accessible")
            return false
        }
        create.tap()
        let tag = tagPanel.buttons[fixtureTag.title].firstMatch
        guard tag.waitForExistence(timeout: 60), tag.isHittable else {
            XCTFail("Created fixture tag did not appear in the tag panel")
            return false
        }
        let verseStarts = [1: "In", 2: "The same", 3: "All things"]
        for (index, verse) in fixtureTag.verses.enumerated() {
            guard let fragment = verseStarts[verse] else {
                XCTFail("Unsupported fixture verse John 1:\(verse)")
                return false
            }
            let reference = webView.staticTexts["1:\(verse)"].firstMatch
            let nextReference = webView.staticTexts["1:\(verse + 1)"].firstMatch
            guard reference.waitForExistence(timeout: 30), nextReference.waitForExistence(timeout: 30) else {
                XCTFail("John 1:\(verse) reference was not found")
                return false
            }
            for _ in 0..<8 {
                let position = (reference.frame.midY - webView.frame.minY) / webView.frame.height
                if position >= 0.12 && position <= 0.48 { break }
                let startY: CGFloat = position < 0.12 ? 0.40 : 0.65
                let endY: CGFloat = position < 0.12 ? 0.65 : 0.40
                webView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: startY)).press(
                    forDuration: 0.1,
                    thenDragTo: webView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: endY)),
                    withVelocity: .slow, thenHoldForDuration: 0.1
                )
            }
            guard let verseStart = webView.staticTexts.matching(identifier: fragment).allElementsBoundByIndex.first(where: { candidate in
                candidate.isHittable && candidate.frame.midY >= reference.frame.minY &&
                    candidate.frame.midY < nextReference.frame.minY
            }), tag.isHittable else {
                XCTFail("John 1:\(verse) or fixture tag was not accessible for assignment")
                return false
            }
            verseStart.tap()
            tag.tap()
            let tagRow = tagPanel.buttons.containing(.button, identifier: fixtureTag.title).firstMatch
            let count = tagRow.buttons["(\(index + 1) | \(index + 1))"].firstMatch
            guard count.waitForExistence(timeout: 60) else {
                XCTFail("Fixture tag assignment count did not appear for John 1:\(verse)")
                return false
            }
        }
        return true
    }

    private func saveFixtureNote(_ fixtureNote: SmokeFixture.Annotations.Note, in webView: XCUIElement) -> Bool {
        let indicator = webView.buttons["Click to add a note 1:\(fixtureNote.verse)"].firstMatch
        guard indicator.waitForExistence(timeout: 30) else {
            XCTFail("Note indicator for John 1:\(fixtureNote.verse) was not found")
            return false
        }
        for _ in 0..<8 {
            let position = (indicator.frame.midY - webView.frame.minY) / webView.frame.height
            if position >= 0.27 && position <= 0.48 { break }
            let startY: CGFloat = position < 0.27 ? 0.40 : 0.65
            let endY: CGFloat = position < 0.27 ? 0.65 : 0.40
            let start = webView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: startY))
            let end = webView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: endY))
            start.press(forDuration: 0.1, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.1)
        }
        guard indicator.isHittable else {
            XCTFail("Note indicator for John 1:\(fixtureNote.verse) was not accessible")
            return false
        }
        indicator.tap()
        let editor = webView.textViews.firstMatch
        guard editor.waitForExistence(timeout: 30) else {
            XCTFail("Note editor for John 1:\(fixtureNote.verse) was not found")
            return false
        }
        var editorPositioned = false
        for _ in 0..<8 {
            let webViewFrame = webView.frame
            let editorFrame = editor.frame
            let top = webViewFrame.minY + min(180, webViewFrame.height * 0.35)
            let bottom = webViewFrame.maxY - min(140, webViewFrame.height * 0.25)
            if editor.isHittable && editorFrame.minY >= top && editorFrame.maxY <= bottom {
                editorPositioned = true
                break
            }
            let startY: CGFloat = editorFrame.midY < top ? 0.25 : 0.48
            let endY: CGFloat = editorFrame.midY < top ? 0.48 : 0.25
            let start = webView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: startY))
            let end = webView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: endY))
            start.press(forDuration: 0.1, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.1)
        }
        guard editorPositioned else {
            XCTFail("Note editor for John 1:\(fixtureNote.verse) was not accessible")
            return false
        }
        editor.tap()
        let focused = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "hasKeyboardFocus == YES"), object: editor
        )
        guard XCTWaiter.wait(for: [focused], timeout: 15) == .completed else {
            XCTFail("Note editor for John 1:\(fixtureNote.verse) did not receive keyboard focus")
            return false
        }
        editor.typeText(fixtureNote.text)
        let visibleReference = (1...10).lazy.map { webView.staticTexts["1:\($0)"].firstMatch }.first { reference in
            reference.isHittable && reference.frame.minY >= webView.frame.minY + 100 &&
                reference.frame.maxY <= webView.frame.maxY - 40
        }
        guard let visibleReference = visibleReference else {
            XCTFail("No verse reference was accessible to dismiss the keyboard")
            return false
        }
        visibleReference.tap()
        let save = webView.links["Save"].firstMatch
        guard save.waitForExistence(timeout: 30) else {
            XCTFail("Save control for John 1:\(fixtureNote.verse) was not found")
            return false
        }
        for _ in 0..<8 {
            let frame = save.frame
            let pane = webView.frame
            if save.isHittable && frame.minY >= pane.minY + 100 && frame.maxY <= pane.maxY - 80 { break }
            let startY: CGFloat = frame.midY < pane.minY + 100 ? 0.40 : 0.65
            let endY: CGFloat = frame.midY < pane.minY + 100 ? 0.65 : 0.40
            webView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: startY)).press(
                forDuration: 0.1,
                thenDragTo: webView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: endY)),
                withVelocity: .slow, thenHoldForDuration: 0.1
            )
        }
        guard save.isHittable else {
            XCTFail("Save control for John 1:\(fixtureNote.verse) was not accessible")
            return false
        }
        save.tap()
        let savedNote = webView.staticTexts.matching(
            NSPredicate(format: "label CONTAINS[c] %@", fixtureNote.text)
        ).firstMatch
        guard savedNote.waitForExistence(timeout: 60) else {
            XCTFail("Saved note for John 1:\(fixtureNote.verse) was not found")
            return false
        }
        for _ in 0..<8 {
            let frame = savedNote.frame
            let pane = webView.frame
            if savedNote.isHittable && frame.minY >= pane.minY + 120 && frame.maxY <= pane.maxY - 100 { break }
            let startY: CGFloat = frame.midY < pane.minY + 120 ? 0.40 : 0.65
            let endY: CGFloat = frame.midY < pane.minY + 120 ? 0.65 : 0.40
            webView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: startY)).press(
                forDuration: 0.1,
                thenDragTo: webView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: endY)),
                withVelocity: .slow, thenHoldForDuration: 0.1
            )
        }
        guard savedNote.isHittable else {
            XCTFail("Saved note for John 1:\(fixtureNote.verse) was not visible")
            return false
        }
        return true
    }

    private func verifyReloadedNoteDate(_ fixtureNote: SmokeFixture.Annotations.Note, in webView: XCUIElement) -> Bool {
        let bookSelector = webView.staticTexts["\u{f518}"].firstMatch
        guard bookSelector.waitForExistence(timeout: 120), bookSelector.isHittable else {
            XCTFail("Book selector was not accessible")
            return false
        }
        bookSelector.tap()
        let john = webView.links["John"].firstMatch
        guard john.waitForExistence(timeout: 60) else {
            XCTFail("John was not available")
            return false
        }
        for _ in 0..<8 {
            if john.isHittable { break }
            webView.swipeUp()
        }
        guard john.isHittable else {
            XCTFail("John was not hittable")
            return false
        }
        john.tap()
        let chapter = webView.links["1"].firstMatch
        guard chapter.waitForExistence(timeout: 60), chapter.isHittable else {
            XCTFail("John chapter 1 was not accessible")
            return false
        }
        chapter.tap()
        let note = webView.staticTexts[fixtureNote.text].firstMatch
        guard note.waitForExistence(timeout: 120), note.isHittable else {
            XCTFail("John 1:\(fixtureNote.verse) note did not appear after reload")
            return false
        }
        guard !webView.staticTexts["Invalid Date"].exists else {
            XCTFail("A note timestamp was invalid")
            return false
        }
        let reference = webView.staticTexts["1:\(fixtureNote.verse)"].firstMatch
        let nextReference = webView.staticTexts["1:\(fixtureNote.verse + 1)"].firstMatch
        let dates = webView.staticTexts.matching(
            NSPredicate(format: "label MATCHES %@", "[0-9]{1,2}/[0-9]{1,2}/[0-9]{4}")
        ).allElementsBoundByIndex
        guard dates.contains(where: { date in
            date.isHittable && date.frame.midY >= reference.frame.minY && date.frame.midY < nextReference.frame.minY
        }) else {
            XCTFail("John 1:\(fixtureNote.verse) note date was not visible")
            return false
        }
        return true
    }

    private func verifyErrorReportingDisabled(in webView: XCUIElement, optionsButton: XCUIElement) -> Bool {
        optionsButton.tap()
        let errorReporting = webView.switches["Send error reports"].firstMatch
        guard errorReporting.waitForExistence(timeout: 30), (errorReporting.value as? String) == "0" else {
            XCTFail("Error reporting was not disabled after relaunch")
            return false
        }
        let back = webView.buttons.matching(NSPredicate(format: "label ENDSWITH %@", "Back")).firstMatch
        guard back.waitForExistence(timeout: 30), back.isHittable else {
            XCTFail("Display options Back button was not accessible")
            return false
        }
        back.tap()
        let menuClosed = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "exists == NO"), object: errorReporting
        )
        guard XCTWaiter.wait(for: [menuClosed], timeout: 30) == .completed else {
            XCTFail("Display options did not close")
            return false
        }
        return true
    }

    private func verifyFixtureAnnotations(_ annotations: SmokeFixture.Annotations, in webView: XCUIElement) -> Bool {
        let verses = Set(annotations.tags.flatMap { $0.verses } + annotations.notes.map { $0.verse }).sorted()
        for verse in verses {
            let reference = webView.staticTexts["1:\(verse)"].firstMatch
            let nextReference = webView.staticTexts["1:\(verse + 1)"].firstMatch
            guard reference.waitForExistence(timeout: 60), nextReference.waitForExistence(timeout: 30) else {
                XCTFail("John 1:\(verse) boundaries were not found")
                return false
            }
            for _ in 0..<8 {
                let position = (reference.frame.midY - webView.frame.minY) / webView.frame.height
                if position >= 0.12 && position <= 0.42 { break }
                let startY: CGFloat = position < 0.12 ? 0.40 : 0.65
                let endY: CGFloat = position < 0.12 ? 0.65 : 0.40
                webView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: startY)).press(
                    forDuration: 0.1,
                    thenDragTo: webView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: endY)),
                    withVelocity: .slow, thenHoldForDuration: 0.1
                )
            }
            let top = reference.frame.minY
            let bottom = nextReference.frame.minY
            let expected = annotations.tags.filter { $0.verses.contains(verse) }.map { $0.title } +
                annotations.notes.filter { $0.verse == verse }.map { $0.text }
            for text in expected {
                let candidates = webView.staticTexts.matching(identifier: text).allElementsBoundByIndex
                guard candidates.contains(where: { candidate in
                    candidate.isHittable && candidate.frame.midY >= top && candidate.frame.midY < bottom
                }) else {
                    XCTFail("Expected annotation \(text) was not visible on John 1:\(verse)")
                    return false
                }
            }
        }
        return true
    }

    func testFirstLaunchReachesPrivacyOptions() throws {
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

        let privacyDialog = webView.otherElements.matching(
            NSPredicate(format: "label BEGINSWITH[c] %@", "Ezra Bible App - Confirm data privacy options")
        ).firstMatch
        let crashReports = privacyDialog.switches.firstMatch
        guard crashReports.waitForExistence(timeout: 15), privacyDialog.switches.count == 1 else {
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
        guard modulePrompt.waitForExistence(timeout: 60) else {
            XCTFail("Module selection did not appear")
            return
        }

        let filter = webView.textFields.matching(
            NSPredicate(format: "placeholderValue == %@", "Filter...")
        ).firstMatch
        guard filter.waitForExistence(timeout: 60), filter.isHittable else {
            XCTFail("Module filter was not accessible")
            return
        }
        filter.tap()
        filter.typeText("[KJV]")

        let kjv = webView.switches.matching(
            NSPredicate(format: "label ENDSWITH %@", "[KJV]")
        ).firstMatch
        guard kjv.waitForExistence(timeout: 60), kjv.isHittable else {
            XCTFail("KJV module switch was not accessible after filtering")
            return
        }
        if (kjv.value as? String) != "1" {
            kjv.tap()
        }
        let moduleSelected = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "value == %@", "1"), object: kjv
        )
        guard XCTWaiter.wait(for: [moduleSelected], timeout: 15) == .completed else {
            XCTFail("KJV module was not selected")
            return
        }
        guard next.isHittable else {
            XCTFail("Module assistant Next control was not hittable on the module page")
            return
        }
        next.tap()
        let installationHeading = webView.staticTexts.matching(
            NSPredicate(format: "label BEGINSWITH[c] %@", "Installing selected")
        ).firstMatch
        guard installationHeading.waitForExistence(timeout: 60) else {
            XCTFail("Module installation did not start")
            return
        }
        let installed = webView.staticTexts["done"].firstMatch
        guard installed.waitForExistence(timeout: 360) else {
            XCTFail("KJV installation did not report success")
            return
        }

        let assistantDialog = webView.otherElements["Configure Bible Translations, web dialog"].firstMatch
        let closeControl = assistantDialog.buttons["\u{f410}"].firstMatch
        let installationComplete = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "exists == YES AND hittable == YES"), object: closeControl
        )
        guard XCTWaiter.wait(for: [installationComplete], timeout: 360) == .completed else {
            XCTFail("Module assistant did not unlock after installation")
            return
        }

        let finish = webView.menuItems["Finish"].firstMatch
        guard finish.waitForExistence(timeout: 30) else {
            XCTFail("Module assistant Finish control did not appear")
            return
        }
        let finishReady = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "enabled == YES AND hittable == YES"), object: finish
        )
        guard XCTWaiter.wait(for: [finishReady], timeout: 360) == .completed else {
            XCTFail("Module assistant did not finish installing modules")
            return
        }
        finish.tap()
        let assistantClosed = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "exists == NO"), object: installationHeading
        )
        guard XCTWaiter.wait(for: [assistantClosed], timeout: 60) == .completed else {
            XCTFail("Module assistant did not close after finishing installation")
            return
        }
        let currentTranslation = webView.otherElements["KJV"].firstMatch
        guard currentTranslation.waitForExistence(timeout: 60) else {
            XCTFail("Installed KJV did not appear in the reading UI")
            return
        }
        print("EZRA_SMOKE_PASS kjv-installed")

        let bookSelector = webView.staticTexts["\u{f518}"].firstMatch
        guard bookSelector.waitForExistence(timeout: 60), bookSelector.isHittable else {
            XCTFail("Book selection control was not accessible after installing KJV")
            return
        }
        bookSelector.tap()
        let john = webView.links["John"].firstMatch
        guard john.waitForExistence(timeout: 60) else {
            XCTFail("John was not available in the book selection menu")
            return
        }
        for _ in 0..<8 where !john.isHittable {
            webView.swipeUp()
        }
        guard john.isHittable else {
            XCTFail("John was not hittable in the book selection menu")
            return
        }
        john.tap()
        let chapterOne = webView.links["1"].firstMatch
        guard chapterOne.waitForExistence(timeout: 60) else {
            XCTFail("John chapter selection did not appear")
            return
        }
        guard chapterOne.isHittable else {
            XCTFail("John chapter 1 was not hittable")
            return
        }
        chapterOne.tap()
        let verseReference = webView.staticTexts["1:1"].firstMatch
        guard verseReference.waitForExistence(timeout: 120), verseReference.isHittable else {
            XCTFail("John 1:1 reference did not appear visibly")
            return
        }

        let verseRow = verseReference.frame
        var previousRightEdge = verseRow.maxX
        for fragment in ["In", "the beginning", "was", "the Word"] {
            let candidates = webView.staticTexts.matching(identifier: fragment).allElementsBoundByIndex
            guard let word = candidates.first(where: { candidate in
                let frame = candidate.frame
                return candidate.isHittable && abs(frame.midY - verseRow.midY) <= verseRow.height &&
                    frame.minX >= previousRightEdge && frame.minX - previousRightEdge <= 30
            }) else {
                XCTFail("John 1:1 is missing visible text in order: \(fragment)")
                return
            }
            previousRightEdge = word.frame.maxX
        }
        print("EZRA_SMOKE_PASS john-1")

        let fixtureURL = try XCTUnwrap(
            Bundle(for: EzraSmokeUITests.self).url(forResource: "EzraSmokeScenarios", withExtension: "json"),
            "Shared smoke fixture was not included in the UI test bundle"
        )
        let fixture = try JSONDecoder().decode(SmokeFixture.self, from: Data(contentsOf: fixtureURL))
        guard !fixture.annotationsFixture.tags.isEmpty, !fixture.annotationsFixture.notes.isEmpty else {
            XCTFail("Shared smoke fixture has no tags or notes")
            return
        }

        let tagPanelButton = webView.buttons["\u{f02c}"].firstMatch
        guard tagPanelButton.waitForExistence(timeout: 30), tagPanelButton.isHittable else {
            XCTFail("Tag panel control was not accessible")
            return
        }
        tagPanelButton.tap()
        let tagPanel = webView.otherElements["complementary"].firstMatch
        let tagGroups = tagPanel.buttons["Tag groups"].firstMatch
        guard tagGroups.waitForExistence(timeout: 30), tagGroups.isHittable else {
            XCTFail("Tag panel did not open")
            return
        }

        for fixtureTag in fixture.annotationsFixture.tags {
            guard !fixtureTag.title.isEmpty, !fixtureTag.verses.isEmpty,
                createFixtureTag(fixtureTag, in: webView, tagPanel: tagPanel) else {
                XCTFail("Could not create or assign fixture tag \(fixtureTag.title)")
                return
            }
        }
        tagPanelButton.tap()

        let optionsButton = webView.staticTexts["\u{f013}"].firstMatch
        guard optionsButton.waitForExistence(timeout: 30), optionsButton.isHittable else {
            XCTFail("Display options control was not accessible")
            return
        }
        guard verifyErrorReportingDisabled(in: webView, optionsButton: optionsButton) else {
            return
        }
        print("EZRA_SMOKE_PASS privacy-relaunch")
        guard enableDisplayOption("Show notes", in: webView, optionsButton: optionsButton),
            enableDisplayOption("Show note indicators", in: webView, optionsButton: optionsButton) else {
            return
        }

        let fixtureNotes = fixture.annotationsFixture.notes
        for fixtureNote in fixtureNotes {
            guard saveFixtureNote(fixtureNote, in: webView) else {
                return
            }
        }
        guard verifyFixtureAnnotations(fixture.annotationsFixture, in: webView) else {
            return
        }
        print("EZRA_SMOKE_PASS annotations-visible")

        app.terminate()
        app.launch()
        guard app.state == .runningForeground else {
            XCTFail("App did not return to the foreground after relaunch")
            return
        }
        let relaunchWebView = app.webViews.firstMatch
        guard relaunchWebView.waitForExistence(timeout: 45) else {
            XCTFail("Cordova WKWebView did not appear after annotation relaunch")
            return
        }

        guard verifyFixtureAnnotations(fixture.annotationsFixture, in: relaunchWebView),
            verifyReloadedNoteDate(fixtureNotes[0], in: relaunchWebView) else {
            return
        }
        print("EZRA_SMOKE_PASS annotations-relaunch")
    }
}