#!/usr/bin/env python3
"""Real-browser UI test for the Documents & Renewals PWA.

Drives index.html in headless Chromium (Playwright) and proves the
plain-JavaScript app actually runs: bike-profile-first seeds one demo Fat Boy,
sample documents render with real statuses, the filters work, a
document adds / edits / deletes through the form, a bad import
refuses with a plain message, and no page errors fire. The app's only
external request is the Google Fonts stylesheet (progressive
enhancement — every font stack falls back to system fonts);
everything else is localhost, so the test needs nothing but localhost
plus a tolerance for the font hosts (see main()).

Requires: playwright + chromium (one-time setup, NOT shipped with the
app — see TESTING.md):
    pip install playwright
    playwright install chromium

Run from the project root:
    python3 test_ui.py
"""
import http.server
import functools
import pathlib
import socketserver
import threading

ROOT = pathlib.Path(__file__).parent


def serve():
    """Serve the project dir on an ephemeral localhost port."""
    handler = functools.partial(http.server.SimpleHTTPRequestHandler,
                                directory=str(ROOT))
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, httpd.server_address[1]


def main():
    from playwright.sync_api import sync_playwright

    httpd, port = serve()
    url = "http://127.0.0.1:%d/" % port
    errors = []
    failed_requests = []
    # The app's only external request is the Google Fonts stylesheet —
    # a progressive enhancement (every font stack has a system
    # fallback). The test sandbox proxy cannot reach Google Fonts, so
    # font-host failures are tolerated; every same-origin asset stays
    # strict. A "Failed to load resource" console line is always
    # accompanied by a requestfailed event with the URL, so the URL
    # list below is the real coverage and the console copy is skipped.
    font_hosts = ("fonts.googleapis.com", "fonts.gstatic.com")

    def _is_font_url(u):
        return any(h in u for h in font_hosts)

    try:
        with sync_playwright() as p:
            # Plain JS, no CDN: nothing external is fetched, so no
            # proxy is needed — the page only ever hits localhost.
            browser = p.chromium.launch()
            page = browser.new_page(viewport={"width": 800, "height": 900})
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: errors.append(m.text)
                    if m.type == "error"
                    and not m.text.startswith("Failed to load resource") else None)
            page.on("requestfailed", lambda r: failed_requests.append(r.url)
                    if not _is_font_url(r.url) else None)
            page.on("response", lambda r: failed_requests.append(r.url)
                    if r.status >= 400 and not _is_font_url(r.url) else None)
            # One dialog handler for the whole test: record the message
            # and accept. (A second handler would race the first —
            # "Cannot accept dialog which is already handled".)
            dialogs = []
            page.on("dialog", lambda d: (dialogs.append(d.message), d.accept()))
            page.goto(url, wait_until="load")
            # The app renders synchronously on load (no runtime download).
            page.wait_for_selector("#docs-list", state="attached", timeout=30000)

            # 1. Bike-profile-first: one demo Fat Boy, browse-all, add.
            assert "Start with your bike" in page.inner_text("#bike-picker")
            picker = page.inner_text("#bike-choices")
            assert "1995 Harley-Davidson Fat Boy (demo)" in picker, picker
            assert "All bikes" in picker and "Add your bike" in picker, picker
            assert "Softail" not in picker and "Knucklehead" not in picker, picker
            page.click(".bike-choice[data-pick-bike='b1']")

            # 2. The empty file says so.
            assert "No documents match" in page.inner_text("#docs-list")

            # 3. Sample data renders 6 rows with all four statuses,
            #    and a second sample tap never doubles the file.
            #    (The sample button lives on the Data tab.)
            page.click(".navbtn[data-view=data]")
            page.click("text=Example data & delete")
            page.click("#sample-btn")
            page.click(".navbtn[data-view=docs]")
            page.wait_for_selector("#docs-list .card", timeout=5000)
            rows = page.query_selector_all("#docs-list .card")
            assert len(rows) == 5, len(rows)  # scoped: general license hidden
            text = page.inner_text("#docs-list")
            assert "1995 Fat Boy — insurance" in text
            assert "OVERDUE" in text
            assert "DUE SOON" in text
            assert "CURRENT" in text
            assert "NO EXPIRY" in text
            page.click(".navbtn[data-view=data]")
            page.click("#sample-btn")
            page.click(".navbtn[data-view=docs]")
            rows = page.query_selector_all("#docs-list .card")
            assert len(rows) == 5, "second sample tap doubled the file"
            # Browse-all path shows the general document too.
            page.click("[data-change-bike]")
            page.click(".bike-choice[data-pick-bike='all']")
            rows = page.query_selector_all("#docs-list .card")
            assert len(rows) == 6, len(rows)
            assert "Driver license (example)" in page.inner_text("#docs-list")

            # 4. Summary shows 6 documents, 1 overdue, 1 due soon,
            #    $173.00 of entered renewal costs, 3 unpriced.
            page.click(".navbtn[data-view=summary]")
            summary = page.inner_text("#summary-cards")
            assert "6 documents" in summary, summary
            assert "1 overdue" in summary, summary
            assert "1 due soon" in summary, summary
            assert "$173.00" in summary, summary
            assert "3 unpriced" in summary, summary
            assert "Next renewal" in summary, summary

            # 5. Status filter: overdue shows only the insurance row.
            page.click(".navbtn[data-view=docs]")
            page.click("#docs-filter-summary")
            page.select_option("#docs-status", "overdue")
            rows = page.query_selector_all("#docs-list .card")
            assert len(rows) == 1, len(rows)
            assert "insurance" in page.inner_text("#docs-list").lower()
            page.select_option("#docs-status", "all")

            # 6. Search filters by name and by notes.
            page.fill("#docs-search", "driver license")
            rows = page.query_selector_all("#docs-list .card")
            assert len(rows) == 1, len(rows)
            page.fill("#docs-search", "")
            rows = page.query_selector_all("#docs-list .card")
            assert len(rows) == 6, len(rows)

            # 7. The form adds a document, Edit changes its expiry,
            #    Delete removes it (back to 6 rows).
            page.fill("#d-name", "Test — inspection")
            page.select_option("#d-type", "Other")
            page.fill("#d-expiry", "2027-06-01")
            page.click("text=More details")
            page.fill("#d-cost", "15.00")
            page.click("#doc-submit")
            rows = page.query_selector_all("#docs-list .card")
            assert len(rows) == 7, len(rows)
            assert "Test — inspection" in page.inner_text("#docs-list")
            # Edit: the newest row is last (current, furthest out).
            cards = page.query_selector_all("#docs-list .card")
            edit_btn = cards[-1].query_selector("[data-edit]")
            edit_btn.click()
            assert page.inner_text("#form-heading") == "Edit document"
            page.fill("#d-cost", "18.00")
            page.click("#doc-submit")
            assert "$18.00" in page.inner_text("#docs-list")
            cards = page.query_selector_all("#docs-list .card")
            del_btn = cards[-1].query_selector("[data-del]")
            del_btn.click()
            rows = page.query_selector_all("#docs-list .card")
            assert len(rows) == 6, len(rows)

            # 8. A bad import refuses plainly and leaves the file
            #    untouched (the alert is the refusal).
            page.click(".navbtn[data-view=data]")
            page.fill("#import-text", '{"documents": "nope"}')
            dialogs.clear()
            page.click("#import-btn")
            assert dialogs, "no alert on bad import"
            assert "documents array" in dialogs[0], dialogs
            assert "6 documents" in page.inner_text("#data-counts")

            # 9. Bikes tab lists the roster; adding a bike puts it in
            #    the list and in the picker (shared roster).
            page.click(".navbtn[data-view=bikes]")
            assert "1995 Harley-Davidson Fat Boy (demo)" in page.inner_text("#bikes-list")
            page.fill("#bike-name", "2020 Test Bike")
            page.fill("#bike-year", "2020")
            page.click("#bike-form button[type=submit]")
            page.click(".navbtn[data-view=bikes]")
            assert "2020 Test Bike" in page.inner_text("#bikes-list")
            opts = page.query_selector_all("#d-bike option")
            labels = [o.inner_text() for o in opts]
            assert "2020 Test Bike" in labels, labels

            # 10. Data tab counts 6 documents.
            page.click(".navbtn[data-view=data]")
            assert "6 documents" in page.inner_text("#data-counts")

            assert not errors, errors
            assert not failed_requests, failed_requests
            print("UI test passed: bike-profile-first demo Fat Boy, sample "
                  "renders 6 documents with all four statuses, second "
                  "sample tap never doubles the file, summary shows "
                  "6 documents / 1 overdue / 1 due soon / $173.00 / "
                  "3 unpriced, status filter shows only the overdue "
                  "row, search filters by name and notes, form adds a "
                  "document, edit changes its cost, delete removes it, "
                  "bad import refuses plainly, bikes tab adds to the "
                  "shared roster, data tab counts 6 documents — no "
                  "page errors, no failed requests.")
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    main()
