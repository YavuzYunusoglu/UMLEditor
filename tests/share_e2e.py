"""Opt-in end-to-end check for the published UML Studio sharing service.

Run with Python, Playwright and Chromium installed:
  python tests/share_e2e.py --live
Uses only fresh profiles and synthetic data. Writes one live snapshot with
normal expiry. --evidence-dir saves the sample link and both screenshots.
"""
import argparse
import re
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

SITE = "https://yavuzyunusoglu.github.io/UMLEditor/"
NAME = "Örnek Oyun Akışı"
SLUG = "ornek-oyun-akisi"
errors = []


def new_page(browser, mobile=False, locale="tr-TR"):
    context = browser.new_context(
        locale=locale, has_touch=mobile, is_mobile=mobile,
        viewport={"width": 390, "height": 844} if mobile else {"width": 1440, "height": 900},
        permissions=["clipboard-read", "clipboard-write"],
    )
    p = context.new_page()
    p.set_default_timeout(20000)
    p.on("pageerror", lambda err: errors.append(str(err)))
    p.on("requestfailed", lambda r: print("Network:", r.method, r.resource_type, r.failure)
         if r.failure != "net::ERR_ABORTED" else None)
    p.on("response", lambda r: print("API:", r.request.method, r.status, r.url.split('/api/')[1].split('/')[0])
         if "/api/" in r.url else None)
    return p


def ready(p):
    p.wait_for_selector("body.ready, .share-status button")
    assert not p.locator(".share-status").count(), p.locator(".share-status").inner_text()


def rename(p, title):
    p.locator("#docName").fill(title)
    p.locator("#docName").press("Enter")
    assert p.locator("#docName").input_value() == title


def publish(p):
    with p.expect_response("**/api/shorten", timeout=30000) as response:
        p.locator("#btnShare").click()
    res = response.value
    assert res.status == 201, res.status
    p.wait_for_selector(".toast.ok, .share-link-input, .toast.error")
    assert not p.locator(".toast.error").count(), p.locator(".toast.error").inner_text()
    link = p.evaluate("navigator.clipboard.readText()")
    assert re.fullmatch(re.escape(SITE) + "#s/" + SLUG + "-[a-zA-Z0-9_-]{34}", link)
    code = link[-34:]
    assert res.json()["id"] == code[:12]
    assert code[12:] not in res.request.post_data
    assert NAME not in res.request.post_data and "GameManager" not in res.request.post_data
    print("PASS Share button, encrypted upload, clipboard and filename. URL length", len(link))
    return link


def check_viewer(p, link, tabs, original, mobile=False):
    p.goto(link, wait_until="domcontentloaded")
    ready(p)
    assert p.locator("#docName").input_value() == NAME
    assert p.locator("#layer-nodes").text_content() == original
    assert p.locator(".tab-name").all_text_contents() == tabs
    assert p.locator("#shareBadge").is_visible()
    assert p.url == link
    assert p.locator("#docName").get_attribute("readonly") is not None
    assert not p.locator("#btnFile:visible, #btnShare:visible, #btnDrive:visible, .panel:visible, .palette:visible, #selBar:visible, #tabAdd:visible, .tab-close:visible, #btnUndo:visible").count()
    assert p.evaluate("localStorage.getItem('umlstudio.autosave')") is None
    desktop = not mobile
    if options.evidence_dir:
        p.evaluate("document.fonts.ready")
        p.screenshot(path=options.evidence_dir / ("desktop.png" if desktop else "mobile.png"))
    print("PASS", "desktop" if desktop else "mobile", "read-only UI, name, tabs and original content")
    original_content = p.locator("#layer-nodes").inner_html()
    original_edges = p.locator("#layer-edges").inner_html()
    node = p.locator("#layer-nodes .node").first
    if desktop:
        node.dblclick(force=True)
        assert not p.locator("#inlineEditor:visible").count()
        node.click(button="right", force=True)
        assert not p.locator(".menu:visible").count()
        p.keyboard.press("Control+a")
        p.keyboard.press("Delete")
        p.keyboard.press("Control+d")
        p.keyboard.press("Control+z")
        assert not p.locator(".modal:visible").count()
        before = p.locator("#viewport").get_attribute("transform")
        box = node.bounding_box()
        x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        p.mouse.move(x, y)
        p.mouse.down()
        p.mouse.move(x + 60, y + 35, steps=5)
        p.mouse.up()
        assert p.locator("#viewport").get_attribute("transform") != before
        print("PASS double-click, context menu, keyboard shortcuts and drag-to-pan")
    else:
        node.tap(force=True)
        assert not p.locator("#selBar:visible").count()
    assert p.locator("#layer-nodes").inner_html() == original_content
    assert p.locator("#layer-edges").inner_html() == original_edges
    zoom = p.locator("#zoomLabel").inner_text()
    p.locator("#zoomIn").click()
    assert p.locator("#zoomLabel").inner_text() != zoom
    p.locator("#btnFit").click()
    assert p.locator("#zoomLabel").inner_text() == zoom
    for i in [1, 2, 3, 0]:
        tab = p.locator("#tabList .tab").nth(i)
        if mobile:
            tab.tap()
        else:
            tab.click()
        assert p.locator(".tab.active .tab-name").inner_text() == tabs[i]
        assert p.locator("#layer-nodes .node").count() > 0
    assert p.locator("#layer-nodes").text_content() == original
    print("PASS zoom, fit and all four tabs")
    p.reload(wait_until="domcontentloaded")
    ready(p)
    assert p.locator("#layer-nodes").text_content() == original
    assert p.evaluate("localStorage.getItem('umlstudio.autosave')") is None
    print("PASS reload with no local autosave")


def main(browser):
    author = new_page(browser)
    author.goto(SITE)
    ready(author)
    rename(author, NAME)
    tabs = author.locator(".tab-name").all_text_contents()
    print("Sample tabs", tabs)
    assert len(tabs) == 4
    original = author.locator("#layer-nodes").text_content()
    assert "GameManager" in original
    # Reproduce the original #share= format for the same sample in memory.
    legacy = author.evaluate("""async () => {
        const json = JSON.stringify(window.App.Store.doc);
        const stream = new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"));
        const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
        const payload = btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
        return location.origin + location.pathname + "#share=" + payload;
    }""")
    link = publish(author)
    assert len(legacy) > len(link)
    if options.evidence_dir:
        (options.evidence_dir / "example.txt").write_text(link, encoding="utf-8")
    rename(author, "Sonraki sürüm")
    author.locator("#canvasWrap").focus()
    author.keyboard.press("Control+a")
    author.keyboard.press("Delete")
    expect(author.locator("#layer-nodes .node")).to_have_count(0)
    print("PASS sender changed title and removed all visible nodes")
    viewer = new_page(browser)
    check_viewer(viewer, link, tabs, original)
    phone = new_page(browser, mobile=True, locale="en-US")
    check_viewer(phone, link, tabs, original, mobile=True)
    author.reload()
    ready(author)
    assert author.locator("#docName").input_value() == "Sonraki sürüm"
    saved = author.evaluate("localStorage.getItem('umlstudio.autosave')")
    assert saved
    # Open the copy in the original profile too. Its autosaved work must survive.
    author.goto(link, wait_until="commit")
    author.wait_for_selector("#shareBadge")
    ready(author)
    assert author.locator("#layer-nodes").text_content() == original
    author.locator("#zoomIn").click()
    author.goto(SITE, wait_until="commit")
    author.wait_for_selector("#btnShare:visible")
    ready(author)
    assert author.locator("#docName").input_value() == "Sonraki sürüm"
    assert author.locator("#layer-nodes .node").count() == 0
    print("PASS sender autosave survived opening shared link in same tab")
    code = link[-34:]
    for broken in [link[:-1], link[:-22] + ("A" if code[12] != "A" else "B") + code[13:],
                   link[:-34] + "0" * 12 + code[12:]]:
        viewer.goto("about:blank")
        viewer.goto(broken, wait_until="domcontentloaded")
        viewer.wait_for_selector(".share-status button")
        assert not viewer.locator("#canvas").is_visible()
        print("PASS rejected invalid link:", viewer.locator(".share-status p").inner_text())
    viewer.goto("about:blank")
    viewer.goto(SITE + "#short=" + SLUG + "-" + code[:12] + "." + code[12:], wait_until="commit")
    ready(viewer)
    assert viewer.locator("#layer-nodes").text_content() == original
    print("PASS previous short link format")
    viewer.goto("about:blank")
    viewer.goto(legacy, wait_until="domcontentloaded")
    ready(viewer)
    assert viewer.locator("#shareBadge").is_visible()
    assert viewer.locator("#layer-nodes").text_content() == original
    assert viewer.locator(".tab-name").all_text_contents() == tabs
    print("PASS old embedded link vs short:", len(legacy), "->", len(link))
    assert not errors, errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", required=True, action="store_true")
    parser.add_argument("--evidence-dir", type=Path)
    options = parser.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        try:
            main(browser)
        finally:
            browser.close()
