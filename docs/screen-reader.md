# Contact form screen reader check

The [pull request workflow](../.github/workflows/screen-reader.yml) builds a fresh copy of the [web compatibility fixture](../scripts/compatibility/lab/site) with the checkout's Kiem CLI. It serves the static output on loopback. The form checks a synthetic address locally and sends no email.

The Ubuntu job starts a separate Xvfb desktop, D-Bus session, Orca, Speech Dispatcher and Chrome with a fresh profile. [The driver](../scripts/compatibility/lab/orca-check.py) uses keyboard events from xdotool and checks actual focus through AT-SPI. It follows the skip link, tabs through **Reply email** to **Check address**, then submits an empty form. Focus must return to the input. It types a valid test address and submits again. Focus must remain on the button until Tab reaches **Dark mode**.

The check requires Orca’s speech server and reads the screen reader’s own speech output records from a private, line-buffered terminal. It expects exactly one “Enter a complete email address” followed by exactly one “Address checked”. It counts repetitions, including any duplicate caused by a live alert and the input’s description. Browser events and accessible text alone cannot pass this check.

## Reproducing the check

Use an isolated Ubuntu 24.04 runner with Node 24 and Google Chrome. Set `RUNNER_TEMP` to an empty temporary directory and follow the workflow’s shell steps from the repository root. Run the keyboard driver only in the disposable session. Orca debug logs can contain keystrokes and document content. The workflow prints version numbers, focus checks and phrase counts, deletes the temporary profile and trace, and uploads no log.

## Human review

This is a Linux speech output check. It cannot establish how intelligible an utterance sounds, whether speech gets interrupted, or how other browser and assistive technology combinations behave. Repeat the same sequence with a listener, including Safari and VoiceOver on macOS, and record the versions, focus order and any repeated or clipped speech separately. See the [web compatibility report](upgrade-web.md) for the other checks.
