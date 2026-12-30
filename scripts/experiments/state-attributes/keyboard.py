"""Offline Playwright check of two actual build outputs. No remote browser."""
from pathlib import Path
import sys
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


if not __debug__:
    raise RuntimeError('Run the keyboard checks with Python assertions enabled')


def exercise(browser, name, scripts=True, block_runtime=False):
    dist = Path(sys.argv[1]) / name / 'dist/client'
    ctx = browser.new_context(java_script_enabled=scripts, offline=True)
    page = ctx.new_page()
    page.set_default_timeout(5000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))

    def serve(route):
        url = urlsplit(route.request.url)
        path = (dist / (url.path.lstrip('/') or 'index.html')).resolve()
        if url.netloc != '127.0.0.1' or not path.is_relative_to(dist) or not path.is_file():
            errors.append(route.request.url)
            return route.abort()
        if block_runtime and path.suffix == '.js':
            return route.abort()
        route.fulfill(path=path)

    ctx.route('**/*', serve)
    page.goto('http://127.0.0.1/')
    assert not errors, errors
    press = page.keyboard.press
    cdp = ctx.new_cdp_session(page)
    cdp.send('Accessibility.enable')
    states = []

    def focus(expected):
        current = page.evaluate('document.activeElement.id')
        assert current == expected, (expected, current)

    def state(opened, paused):
        assert page.locator('#links').is_visible() == opened
        assert page.locator('#toggle').get_attribute('aria-expanded') == str(opened).lower()
        assert page.locator('#toggle').get_attribute('aria-controls') == 'links'
        assert page.locator('#pause').get_attribute('aria-pressed') == str(paused).lower()
        assert page.locator('#pause').get_attribute('class') == ('control is-paused' if paused else 'control')
        assert page.locator('#refresh').is_disabled() == paused
        assert (page.locator('#refresh').get_attribute('disabled') is not None) == paused
        # The Chromium accessibility tree is distinct from a DOM assertion.
        keys = {}
        for node in cdp.send('Accessibility.getFullAXTree')['nodes']:
            if node['ignored']:
                continue
            key = (node['role']['value'], node.get('name', {}).get('value'))
            if key[0] in ('navigation', 'button', 'link'):
                keys[key] = {p['name']: p['value'].get('value') for p in node.get('properties', [])}
        assert (('link', 'Home') in keys) == opened, keys
        assert (('navigation', 'Main') in keys) == opened, keys
        assert keys['button', 'Refresh'].get('disabled', False) == paused, keys
        if scripts and not block_runtime:
            assert keys['button', 'Menu']['expanded'] == opened, keys
            assert str(keys['button', 'Pause updates']['pressed']).lower() == str(paused).lower(), keys
        else:
            assert ('button', 'Menu') not in keys and ('button', 'Pause updates') not in keys
        states.append(keys)

    try:
        if not scripts or block_runtime:
            state(True, False)
            press('Tab')
            focus('home')
            press('Tab')
            focus('refresh')
        else:
            state(False, False)
            press('Tab')
            focus('toggle')
            press('Enter')
            state(True, False)
            press('Tab')
            focus('home')
            press('Escape')
            focus('toggle')
            state(False, False)
            press('Space')
            state(True, False)
            press('Space')
            state(False, False)
            press('Tab')
            focus('pause')
            press('Space')
            state(False, True)
            press('Tab')
            focus('help')
            press('Shift+Tab')
            focus('pause')
            press('Enter')
            state(False, False)
            press('Tab')
            focus('refresh')
            press('Enter')
            page.wait_for_url('**/?refresh=once')
        assert not errors, errors
        print('PASS', name, 'scripts', scripts, 'blocked runtime', block_runtime, 'AX snapshots', len(states))
        return states
    finally:
        ctx.close()


with sync_playwright() as pw:
    chromium = pw.chromium.launch(headless=True, executable_path=sys.argv[2],
                                  args=['--disable-gpu', '--disable-dev-shm-usage'])
    print('Chromium', chromium.version)
    for scripts in [False, True]:
        first = exercise(chromium, 'module', scripts)
        second = exercise(chromium, 'live', scripts)
        # Compare exposed names, roles and properties for the tested controls.
        for left, right in zip(first, second, strict=True):
            assert left == right, (left, right)
        if not scripts:
            assert first == exercise(chromium, 'live', block_runtime=True)
    chromium.close()
