"""Use the app in a real browser: python tests/test_app.py

Every check runs at desktop and phone size. The AI checks need internet.
Name a check to run only that one, for example: python tests/test_app.py keyboard
"""
import re
import sys
import traceback
from concurrent.futures import ProcessPoolExecutor, as_completed

from browser import browser, serve

SIZES = {"desktop": (1280, 900), "phone": (390, 844)}


def number(text):
    return int(re.sub(r"[^\d]", "", text))


def open_step(page, name):
    page.click(f".top nav a[data-view={name}]")
    page.wait_for_selector(f"#view-{name}:not([hidden])")


def start(page, address):
    page.goto(address)
    page.wait_for_selector("#countries label", state="attached")


def short_by(page):
    return number(page.inner_text("#done-shortfall"))


def check_scenario(page, url):
    start(page, url)
    assert short_by(page) == 68

    # A change shows its result at once, by typing or with the arrow keys
    page.fill("#growth", "30")
    more = short_by(page)
    assert more > 68 and str(more) in page.inner_text("#shortfall-title")
    page.focus("#growth")
    page.keyboard.press("ArrowUp")
    assert page.input_value("#growth") == "31" and short_by(page) >= more

    # Out-of-range and empty input settle on a usable value
    page.fill("#months", "99")
    page.keyboard.press("Tab")
    assert page.input_value("#months") == "36"
    page.fill("#months", "")
    page.keyboard.press("Tab")
    assert page.input_value("#months") == "36"
    page.fill("#budget", "0")
    assert page.text_content("#done-plan").startswith("0 filled")
    page.fill("#budget", "1250000")
    page.keyboard.press("Tab")
    assert page.input_value("#budget") == "1,250,000"

    # The address keeps the scenario
    before = page.text_content("#done-plan")
    page.reload()
    page.wait_for_selector("#countries label", state="attached")
    assert page.text_content("#done-plan") == before

    # Every area works, each table adds up and each plan stays within budget
    for area in ("semiconductor", "hydrogen", "digital", "automation"):
        page.select_option("#area", area)
        open_step(page, "shortfall")
        rows = [[number(c) for c in row.locator("td").all_inner_texts()[:4]] for row in page.locator("#roles tbody tr").all()]
        for today, leaving, needed, short in rows:
            assert today - leaving + short == needed
        total = [number(c) for c in page.locator("#roles tfoot td").all_inner_texts()[:4]]
        assert [sum(column) for column in zip(*rows)] == total and total[3] == short_by(page)
        open_step(page, "options")
        costs = page.locator("#ways tr", has_text="Cost").locator("td").all_inner_texts()
        assert len(costs) == 3 and all(number(c) <= 1250000 for c in costs)


def check_keyboard(page, url):
    start(page, url)
    # Countries change without a mouse, and the last one stays
    page.focus("#country-box > summary")
    page.keyboard.press("Enter")
    page.focus("#countries input[value=US]")
    page.keyboard.press("Space")
    assert page.inner_text("#country-names") == "Austria, Germany"
    for code in ("AT", "DE"):
        page.locator(f"#countries input[value={code}]").click()
    assert page.locator("#countries input:checked").count() == 1
    page.keyboard.press("Escape")
    assert page.locator("#country-box").get_attribute("open") is None
    assert page.evaluate("document.activeElement.parentElement.id") == "country-box"

    # Focus follows a tab to its heading, and Back returns
    start(page, url + "#area=automation&in=AT-DE-US")
    page.reload()
    page.wait_for_selector("#countries label", state="attached")
    for name in ("options", "plan"):
        page.focus(f".top nav a[data-view={name}]")
        page.keyboard.press("Enter")
        assert page.evaluate("document.activeElement.id") == f"{name}-title"
        assert page.locator(".top nav a[aria-current]").get_attribute("data-view") == name
    page.go_back()
    page.wait_for_selector("#view-options:not([hidden])")

    # Options follow the arrow keys and keep focus
    page.locator("#ways input:checked").focus()
    page.keyboard.press("ArrowRight")
    assert page.locator("#ways input:checked").get_attribute("value") == "hire"
    assert page.evaluate("document.activeElement.value") == "hire"
    assert page.text_content("#done-options") == "Hiring only"
    page.keyboard.press("ArrowLeft")

    # Urgent roles come first
    open_step(page, "plan")
    page.focus("[data-first=controls_dev]")
    page.keyboard.press("Space")
    assert page.locator("[data-first=controls_dev]").is_checked()
    assert page.evaluate("document.activeElement.dataset.first") == "controls_dev"
    assert "first=controls_dev" in page.url
    assert "12 of 12 filled" in page.locator(".group").first.inner_text()


def check_details(page, url):
    start(page, url)
    open_step(page, "plan")
    # Lines add up to the total, sites to their line, and each calculation to its site
    shown_total = number(page.text_content("#done-plan").split(",", 1)[1])
    lines = page.locator(".line").all()
    assert len(lines) > 5
    total = 0
    for line in lines:
        line.locator("> summary").click()
        line.locator(".why").first.wait_for(state="attached")
        cost = number(line.locator("> summary .cost").inner_text())
        people = number(line.locator("> summary .who b").inner_text())
        total += cost
        sites = line.locator(".site").all()
        parts = []
        for site in sites or [line]:
            if sites:
                if site.get_attribute("open") is None:
                    site.locator("summary").click()
                label = site.locator("summary").inner_text()
                people, shown = number(label.split(" from ")[0]), number(label.split("\u20ac")[1])
            else:
                shown = cost
            parts.append(shown)
            items = site.locator(".why > div", has=page.locator(".sum")).locator("li")
            values = [number(li.locator("span").last.inner_text()) for li in items.all()]
            assert abs(sum(values[:-1]) - values[-1]) <= 1, values
            each = people if "one person" in items.last.inner_text() else 1
            assert values[-1] * each == shown, (values, people, shown)
        assert sum(parts) == cost
    assert total == shown_total

    # Questions are answered from the plan
    questions = page.locator("#questions details").all()
    assert len(questions) == 5
    for question in questions:
        question.locator("summary").click()
        question.locator("p").wait_for()
        assert len(question.locator("p").inner_text()) > 20

    page.click("#assumptions-box > summary")
    page.fill("#a-leavers", "0")
    assert short_by(page) == 32
    page.click("#reset")
    assert short_by(page) == 68 and page.input_value("#a-leavers") == "100"
    page.click(".brand")  # a click elsewhere closes it
    assert page.locator("#assumptions-box").get_attribute("open") is None

    # Clicking the budget chart sets the budget
    open_step(page, "options")
    box = page.locator("#curve svg").bounding_box()
    page.locator("#curve svg").click(position={"x": box["width"] * 0.55, "y": box["height"] / 2})
    assert "budget=500000" not in page.url
    page.mouse.move(0, 0)


def check_report(page, url):
    start(page, url)
    pages = page.pdf(prefer_css_page_size=True)
    assert len(re.findall(rb"/Type\s*/Page\b", pages)) == 2
    text = page.locator("#report").text_content()
    for part in ("Automation will be 68 people short", "Options compared", "The plan", "Still open", "Assumptions", "\u20ac486,491"):
        assert part in text, part
    # The buttons open the print window once each
    page.evaluate("window.printed = 0; window.print = () => { window.printed++ }; 0")
    page.locator(".save-pdf").first.click()
    assert page.evaluate("window.printed") == 1
    assert page.title().startswith("Workforce plan Automation")


def check_new_role(page, url):
    sent = []
    page.on("request", lambda r: sent.append((r.method, r.url, r.post_data or "")))
    start(page, url)
    open_step(page, "plan")
    page.click("#add-role")
    page.fill("#description", "Hi")
    page.click("#find")
    assert "short sentence" in page.inner_text("#describe-status")

    # Without the model the app says so and carries on
    page.route("**/cdn.jsdelivr.net/**", lambda route: route.abort())
    page.click("text=Robot trainer")
    page.wait_for_selector("#describe-status:has-text('could not be loaded')")
    page.unroute("**/cdn.jsdelivr.net/**")
    page.reload()
    page.wait_for_selector("#view-role:not([hidden])")

    page.click("text=Smart valve specialist")
    page.wait_for_selector("#match .close-job", timeout=60000)
    skills = page.locator(".chips li").all_inner_texts()
    assert any("Compressor valve technology" in s for s in skills), skills
    assert any("Sensors" in s for s in skills), skills
    count = len(skills)
    page.locator(".chips button").last.click()
    assert page.locator(".chips li").count() == count - 1
    page.select_option("#add-skill", "plc")
    assert page.locator(".chips li").count() == count

    text = page.input_value("#description")
    page.fill("#role-name", "<b>Valve</b> specialist")
    page.fill("#role-count", "4")
    page.click("text=Add to the plan")
    assert short_by(page) == 72
    assert page.locator("#groups").inner_html().count("&lt;b&gt;Valve&lt;/b&gt;") >= 1
    page.locator(".added button").click()
    assert short_by(page) == 68

    # Nothing typed leaves the device
    for method, address, body in sent:
        assert method == "GET" and not body, (method, address)
        assert "valve" not in address.lower().split("#")[0] and text[:20] not in address


CHECKS = [check_scenario, check_keyboard, check_details, check_report, check_new_role]


def run(job):
    check, size = job
    width, height = SIZES[size]
    problems = []
    expected = "cdn.jsdelivr.net" if check is check_new_role else None
    with serve() as url, browser() as b:
        page = b.new_page(viewport={"width": width, "height": height}, has_touch=size == "phone")
        page.set_default_timeout(15000)

        def log(message):
            blocked = expected and ("ERR_FAILED" in message.text or "dynamically imported module" in message.text)
            if message.type == "error" and not blocked:
                problems.append(f"console: {message.text}")

        page.on("console", log)
        page.on("pageerror", lambda e: problems.append(f"page error: {e}"))
        try:
            check(page, url)
            shown = page.inner_text("body")
            for slip in ("[object", "undefined", "NaN", "null"):
                if slip in shown:
                    problems.append(f"the page shows '{slip}'")
            wide = page.evaluate("document.documentElement.scrollWidth - innerWidth")
            if wide > 0:
                problems.append(f"page is {wide}px too wide")
        except Exception:
            problems.append(traceback.format_exc(limit=-2))
    return f"{check.__name__[6:].replace('_', ' ')}, {size}", problems


if __name__ == "__main__":
    chosen = [c for c in CHECKS if not sys.argv[1:] or any(word in c.__name__ for word in sys.argv[1:])]
    failed = False
    # Three browsers at a time keep memory use low
    with ProcessPoolExecutor(max_workers=3) as pool:
        for job in as_completed([pool.submit(run, (c, s)) for c in chosen for s in SIZES]):
            name, problems = job.result()
            failed = failed or bool(problems)
            print("FAIL" if problems else "ok  ", name, *problems, sep="\n     " if problems else " ", flush=True)
    sys.exit(failed)
