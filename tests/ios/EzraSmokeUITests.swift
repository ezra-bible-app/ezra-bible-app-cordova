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

        let newTag = tagPanel.buttons["+"].firstMatch
        guard newTag.waitForExistence(timeout: 30), newTag.isHittable else {
            XCTFail("New tag control was not accessible")
            return
        }
        newTag.tap()
        let tagDialog = webView.otherElements["New tag, web dialog"].firstMatch
        guard tagDialog.waitForExistence(timeout: 30) else {
            XCTFail("New tag dialog did not open")
            return
        }
        let tagTitle = tagDialog.textFields.firstMatch
        guard tagTitle.waitForExistence(timeout: 30), tagTitle.isHittable else {
            XCTFail("New tag title field was not accessible")
            return
        }
        let fixtureTag = fixture.annotationsFixture.tags[0]
        guard !fixtureTag.title.isEmpty, !fixtureTag.verses.isEmpty else {
            XCTFail("Shared smoke fixture contains an invalid tag")
            return
        }
        tagTitle.tap()
        tagTitle.typeText(fixtureTag.title)
        let createTag = tagDialog.buttons["Create tag"].firstMatch
        guard createTag.waitForExistence(timeout: 30), createTag.isHittable else {
            XCTFail("Create tag button was not accessible")
            return
        }
        createTag.tap()
        let createdTag = tagPanel.buttons[fixtureTag.title].firstMatch
        guard createdTag.waitForExistence(timeout: 60), createdTag.isHittable else {
            XCTFail("Created fixture tag did not appear in the tag panel")
            return
        }

        guard fixtureTag.verses.contains(1) else {
            XCTFail("First fixture tag does not include John 1:1")
            return
        }
        let verseStart = webView.staticTexts.matching(identifier: "In").allElementsBoundByIndex.first { candidate in
            candidate.isHittable && abs(candidate.frame.midY - verseReference.frame.midY) <= verseReference.frame.height
        }
        guard let verseStart = verseStart else {
            XCTFail("John 1:1 text was not accessible for selection")
            return
        }
        verseStart.press(forDuration: 1.0)
        guard createdTag.isHittable else {
            XCTFail("Fixture tag was not accessible after selecting John 1:1")
            return
        }
        createdTag.tap()
        let assignedCount = tagPanel.buttons["(1 | 1)"].firstMatch
        guard assignedCount.waitForExistence(timeout: 60), assignedCount.isHittable else {
            XCTFail("Fixture tag was not assigned to John 1:1")
            return
        }

        guard fixtureTag.verses.contains(2) else {
            XCTFail("First fixture tag does not include John 1:2")
            return
        }
        let secondReference = webView.staticTexts["1:2"].firstMatch
        guard secondReference.waitForExistence(timeout: 30), secondReference.isHittable else {
            XCTFail("John 1:2 reference was not accessible")
            return
        }
        let secondVerseStart = webView.staticTexts.matching(identifier: "The same").allElementsBoundByIndex.first { candidate in
            candidate.isHittable && abs(candidate.frame.midY - secondReference.frame.midY) <= secondReference.frame.height
        }
        guard let secondVerseStart = secondVerseStart else {
            XCTFail("John 1:2 text was not accessible for selection")
            return
        }
        secondVerseStart.press(forDuration: 1.0)
        guard createdTag.isHittable else {
            XCTFail("Fixture tag was not accessible after selecting John 1:2")
            return
        }
        createdTag.tap()
        let secondAssignedCount = tagPanel.buttons["(2 | 2)"].firstMatch
        guard secondAssignedCount.waitForExistence(timeout: 60), secondAssignedCount.isHittable else {
            XCTFail("Fixture tag was not assigned to John 1:2")
            return
        }

        let optionsButton = webView.staticTexts["\u{f013}"].firstMatch
        guard optionsButton.waitForExistence(timeout: 30), optionsButton.isHittable else {
            XCTFail("Display options control was not accessible")
            return
        }
        optionsButton.tap()
        let showNotes = webView.switches["Show notes"].firstMatch
        guard showNotes.waitForExistence(timeout: 30) else {
            XCTFail("Show notes switch was not accessible")
            return
        }
        var notesEnabled = false
        for _ in 0..<3 {
            if (showNotes.value as? String) == "1" {
                notesEnabled = true
                break
            }
            showNotes.tap()
            let enabled = XCTNSPredicateExpectation(
                predicate: NSPredicate(format: "value == %@", "1"), object: showNotes
            )
            if XCTWaiter.wait(for: [enabled], timeout: 5) == .completed {
                notesEnabled = true
                break
            }
        }
        guard notesEnabled else {
            XCTFail("Show notes did not become enabled")
            return
        }

        optionsButton.tap()

        let fixtureNotes = fixture.annotationsFixture.notes
        for fixtureNote in fixtureNotes {
            let verseReference = webView.staticTexts["1:\(fixtureNote.verse)"].firstMatch
            guard verseReference.waitForExistence(timeout: 30), verseReference.isHittable else {
                XCTFail("John 1:\(fixtureNote.verse) reference was not accessible")
                return
            }

            let noteIndicator = webView.buttons["Click to add a note 1:\(fixtureNote.verse)"].firstMatch
            if !noteIndicator.waitForExistence(timeout: 15) {
                for _ in 0..<8 where !noteIndicator.isHittable {
                    webView.swipeUp()
                }
            }
            guard noteIndicator.waitForExistence(timeout: 30), noteIndicator.isHittable else {
                XCTFail("Note indicator for John 1:\(fixtureNote.verse) was not accessible")
                return
            }
            noteIndicator.tap()

            let noteEditor = webView.textViews.firstMatch
            if !noteEditor.waitForExistence(timeout: 30) {
                let fallbackEditor = webView.textFields.firstMatch
                guard fallbackEditor.waitForExistence(timeout: 30), fallbackEditor.isHittable else {
                    XCTFail("Note editor for John 1:\(fixtureNote.verse) was not accessible")
                    return
                }
                fallbackEditor.tap()
                fallbackEditor.typeText(fixtureNote.text)
            } else {
                guard noteEditor.isHittable else {
                    XCTFail("Note editor for John 1:\(fixtureNote.verse) was not hittable")
                    return
                }
                noteEditor.tap()
                noteEditor.typeText(fixtureNote.text)
            }

            let saveNote = webView.links["Save"].firstMatch
            guard saveNote.waitForExistence(timeout: 30), saveNote.isHittable else {
                XCTFail("Save control for John 1:\(fixtureNote.verse) was not accessible")
                return
            }
            saveNote.tap()

            let savedNote = webView.staticTexts.matching(
                NSPredicate(format: "label CONTAINS[c] %@", fixtureNote.text)
            ).firstMatch
            guard savedNote.waitForExistence(timeout: 60), savedNote.isHittable else {
                XCTFail("Saved note for John 1:\(fixtureNote.verse) was not visible")
                return
            }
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

        let relaunchBookSelector = relaunchWebView.staticTexts["\u{f518}"].firstMatch
        guard relaunchBookSelector.waitForExistence(timeout: 120), relaunchBookSelector.isHittable else {
            XCTFail("Book selector was not accessible after annotation relaunch")
            return
        }
        relaunchBookSelector.tap()
        let relaunchJohn = relaunchWebView.links["John"].firstMatch
        guard relaunchJohn.waitForExistence(timeout: 60), relaunchJohn.isHittable else {
            XCTFail("John was not accessible after annotation relaunch")
            return
        }
        relaunchJohn.tap()
        let relaunchChapterOne = relaunchWebView.links["1"].firstMatch
        guard relaunchChapterOne.waitForExistence(timeout: 60), relaunchChapterOne.isHittable else {
            XCTFail("John chapter 1 was not accessible after annotation relaunch")
            return
        }
        relaunchChapterOne.tap()

        let persistedTag = relaunchWebView.staticTexts.matching(
            NSPredicate(format: "label == %@", fixture.annotationsFixture.tags[0].title)
        ).firstMatch
        guard persistedTag.waitForExistence(timeout: 120), persistedTag.isHittable else {
            XCTFail("First fixture tag was not visible after relaunch")
            return
        }
        for fixtureNote in fixture.annotationsFixture.notes {
            let persistedNote = relaunchWebView.staticTexts.matching(
                NSPredicate(format: "label CONTAINS[c] %@", fixtureNote.text)
            ).firstMatch
            guard persistedNote.waitForExistence(timeout: 60), persistedNote.isHittable else {
                XCTFail("Fixture note for John 1:\(fixtureNote.verse) was not visible after relaunch")
                return
            }
        }

        print("EZRA_SMOKE_PASS annotations-relaunch")
    }
}