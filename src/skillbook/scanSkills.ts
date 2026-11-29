// @node: F6.1
// @node: F14.4 (AI_FOUND_SKILL, kept apart from the offline checks)
// @node: F13.7 (DESIGN_SKILL, the optional Design upgrade item of a crew run, kept apart from the offline checks)
// The 16 scan skills as data (version 1). Plain-English text a beginner can read.
import type { ScanSkill } from './types';

export const SCAN_SKILLS: readonly ScanSkill[] = [
  { id: 'scan.frontend.img-alt', title: 'Image without a text description', primary: 'frontend', also: [], severity: 'medium', certainty: 'found', fix: 'guided',
    explain: 'This image has no alt text, so a screen reader cannot say what it shows.', why: 'People who cannot see the image get nothing from it, and search engines learn less about the page.', how: ['Add an alt attribute that describes the image, or alt="" if it is only decoration.'] },
  { id: 'scan.frontend.button-name', title: 'Button without a name', primary: 'frontend', also: [], severity: 'medium', certainty: 'found', fix: 'guided',
    explain: 'This button has no visible text or label, so a screen reader cannot say what it does.', why: 'People using assistive tools will not know what pressing it does.', how: ['Put text inside the button, or add an aria-label that says what it does.'] },
  { id: 'scan.frontend.listener-cleanup', title: 'Event listener that is never removed', primary: 'frontend', also: [], severity: 'low', certainty: 'possible', fix: 'guided',
    explain: 'This file adds a listener to the window or document and never removes one.', why: 'Listeners that stay after a screen piece goes away can pile up and slow the page.', how: ['Remove the listener in the cleanup function that React runs when the piece goes away.'] },
  { id: 'scan.backend.input-validation', title: 'Request data used without a check', primary: 'backend', also: ['security'], severity: 'medium', certainty: 'possible', fix: 'guided',
    explain: 'This file reads data sent by a visitor and no checking step was seen in the same file.', why: 'Unchecked data can be missing, the wrong type, or made to cause harm.', how: ['Check the shape and type of the data before using it, for example with a validation library.'] },
  { id: 'scan.backend.error-leak', title: 'Error details sent to the visitor', primary: 'backend', also: ['security'], severity: 'medium', certainty: 'found', fix: 'guided',
    explain: 'This code sends an error message or stack to the person who made the request.', why: 'Error details can reveal file names, libraries, and data to attackers.', how: ['Send a short general message and write the details to your own logs.'] },
  { id: 'scan.backend.sql-concat', title: 'Database command built from text', primary: 'backend', also: ['security', 'api_data'], severity: 'high', certainty: 'found', fix: 'guided',
    explain: 'This database command is built by joining text together instead of using placeholders.', why: 'A visitor can type text that changes the command, which is called SQL injection.', how: ['Use placeholders and pass the values separately, so they are never treated as part of the command.'] },
  { id: 'scan.backend.no-auth-limit', title: 'Write routes with no sign-in or rate limit seen', primary: 'backend', also: ['security'], severity: 'medium', certainty: 'possible', fix: 'explanation',
    explain: 'The project has routes that change data, and no sign-in, session, or rate-limit code was seen in any loaded file.', why: 'Anyone could send changes, or send them so often that the server is overloaded. This check only reads loaded files, so protection may exist elsewhere.', how: ['Check that write routes require a signed-in user and that requests are limited.'] },
  { id: 'scan.api.route-mismatch', title: 'Request to a route that does not exist', primary: 'api_data', also: ['frontend'], severity: 'medium', certainty: 'found', fix: 'guided',
    explain: 'This code calls an address that no route in the repository answers.', why: 'The request will fail at run time.', how: ['Fix the address or method, or add the missing route.'] },
  { id: 'scan.security.hardcoded-secret', title: 'Secret written in the code', primary: 'security', also: [], severity: 'high', certainty: 'found', fix: 'guided',
    explain: 'This file seems to contain a password, key, or token written directly in it.', why: 'Anyone who can read the repository can use it, and it stays in the history.', how: ['Remove it from the file, replace it with a setting read at run time, and change the secret because it may already be known.'] },
  { id: 'scan.security.dangerous-html', title: 'Page built from raw HTML text', primary: 'security', also: ['frontend'], severity: 'medium', certainty: 'found', fix: 'guided',
    explain: 'This code puts text into the page as HTML instead of as plain text.', why: 'If the text includes script from a visitor, it runs in other people\'s browsers.', how: ['Put the text in as plain text, or clean it before using it as HTML.'] },
  { id: 'scan.security.eval', title: 'Text run as code', primary: 'security', also: [], severity: 'high', certainty: 'found', fix: 'guided',
    explain: 'This code runs a piece of text as a program.', why: 'If any part of the text comes from a visitor, they can run their own code.', how: ['Replace it with normal code, or parse the data instead of running it.'] },
  { id: 'scan.security.target-blank', title: 'Link opening a new tab without protection', primary: 'security', also: ['frontend'], severity: 'low', certainty: 'found', fix: 'auto',
    explain: 'This link opens a new tab but does not say that the new page must not control this one.', why: 'A page opened this way can change the page that opened it, which can be used to send your visitors to a fake site.', how: ['Add rel="noopener noreferrer" to the link.'] },
  { id: 'scan.security.cors-wildcard', title: 'Any website allowed to call the server', primary: 'security', also: ['backend'], severity: 'medium', certainty: 'found', fix: 'guided',
    explain: 'The server allows requests from any website.', why: 'Other sites can then make a visitor\'s browser call your server.', how: ['List only the sites that need access.'] },
  { id: 'scan.security.env-file', title: 'Settings file that should not be in the repository', primary: 'security', also: [], severity: 'high', certainty: 'found', fix: 'guided',
    explain: 'A real settings file (.env) is in the repository.', why: 'These files usually hold secrets, and everyone with access can read them.', how: ['Remove the file from the repository, add it to .gitignore, and change any secrets that were in it.'] },
  { id: 'scan.api.fetch-no-ok-check', title: 'Response used without checking it worked', primary: 'api_data', also: [], severity: 'low', certainty: 'possible', fix: 'guided',
    explain: 'This file reads the reply of a request and never checks whether the request succeeded.', why: 'An error reply may be treated as good data.', how: ['Check the ok or status value of the response before reading it.'] },
  { id: 'scan.api.insecure-url', title: 'Request sent over an unprotected address', primary: 'api_data', also: ['security'], severity: 'medium', certainty: 'found', fix: 'guided',
    explain: 'This code calls an http:// address, which is not encrypted.', why: 'Anyone on the network can read or change what is sent.', how: ['Use https:// instead.'] },
  { id: 'scan.frontend.layout-overflow', title: 'Text that does not fit its box', primary: 'frontend', also: [], severity: 'medium', certainty: 'found', fix: 'guided', kind: 'measured',
    explain: 'In the preview, the text of this element is wider than its box or is cut off.', why: 'On a screen of this width, people may not be able to read all of the text.',
    how: ['Let the box grow or wrap the text, or give the text more room at this screen width.'] },
  // @node: F12.1 (3B-1: code checks and measured checks)
  { id: 'scan.frontend.js-syntax', title: 'JavaScript the browser cannot read', primary: 'frontend', also: ['backend'], severity: 'high', certainty: 'found', fix: 'auto',
    explain: 'The JavaScript in this file has a mistake, so the browser stops reading it at this spot.', why: 'Nothing after the mistake runs, so buttons and other features may not work.',
    how: ['Look at the line shown and the line before it. A missing bracket, quote, or comma is the usual cause.'] },
  { id: 'scan.frontend.balance', title: 'Brackets or quotes that may not match', primary: 'frontend', also: ['backend'], severity: 'medium', certainty: 'possible', fix: 'guided',
    explain: 'The opening and closing brackets or quotes in this file do not seem to pair up.', why: 'A missing closing bracket can break the whole file. This check only counts pairs, so it can be wrong.',
    how: ['Check that every opening bracket and quote has its closing partner.', 'Open the file in your editor, which usually highlights matching brackets.'] },
  { id: 'scan.frontend.html-structure', title: 'Page tags that do not close properly', primary: 'frontend', also: ['backend'], severity: 'medium', certainty: 'found', fix: 'auto',
    explain: 'This page has a tag that is never closed, a closing tag with nothing to close, or a tag closed in the wrong place.', why: 'Browsers guess how to repair this, so the page can look different from what you meant.',
    how: ['Make sure every opening tag has a matching closing tag, in the right order.'] },
  { id: 'scan.frontend.html-id-duplicate', title: 'The same id used twice', primary: 'frontend', also: ['backend'], severity: 'medium', certainty: 'found', fix: 'guided',
    explain: 'The same id appears on more than one tag in this page.', why: 'An id is meant to name one thing. Labels, links, and scripts that use it may pick the wrong tag.',
    how: ['Give each tag its own id, or use a class when several tags share a style.'] },
  { id: 'scan.frontend.html-attr-missing', title: 'A tag is missing something it needs', primary: 'frontend', also: ['backend'], severity: 'low', certainty: 'found', fix: 'guided',
    explain: 'This tag is missing an attribute it needs to work, such as the address of an image or a stylesheet.', why: 'Without it the picture or style cannot load, and nothing tells you why.',
    how: ['Add the missing attribute, for example the file address.'] },
  { id: 'scan.frontend.css-possible-invalid', title: 'Possible invalid CSS', primary: 'frontend', also: ['backend'], severity: 'low', certainty: 'possible', fix: 'guided',
    explain: 'The browser dropped this CSS rule when it read it, so it may be written wrongly.', why: 'A dropped rule has no effect, so the look you expect may not appear. A newer or browser-specific rule can be dropped too.',
    how: ['Check the spelling of the selector and each property.', 'If the rule uses a very new feature, test it in the browsers you care about.'] },
  { id: 'scan.frontend.css-braces', title: 'CSS braces that do not match', primary: 'frontend', also: ['backend'], severity: 'medium', certainty: 'found', fix: 'guided',
    explain: 'This CSS has a curly bracket that is opened and never closed, or closed with nothing to close.', why: 'Rules after the mistake may be read wrongly or ignored, so parts of the page lose their style.',
    how: ['Go to the line shown and check that each opening curly bracket has a closing one.'] },
  { id: 'scan.frontend.layout-overlap', title: 'Boxes that overlap', primary: 'frontend', also: [], severity: 'low', certainty: 'possible', fix: 'guided', kind: 'measured',
    explain: 'In the preview, two boxes that sit side by side in the page flow overlap each other.', why: 'Overlapping text or buttons can hide each other and make parts of the page hard to read or press. Some overlaps are on purpose, so check the design.',
    how: ['Look at the two boxes in the preview and decide whether the overlap is on purpose.', 'If not, give them more space with margin or padding, or let them wrap onto the next line.'] },
  { id: 'scan.frontend.tap-target', title: 'Button or link too small to tap', primary: 'frontend', also: [], severity: 'medium', certainty: 'found', fix: 'guided', kind: 'measured',
    explain: 'This button or link is smaller than 44 pixels, which is hard to tap with a finger.', why: 'On a phone, small targets are easy to miss, so people press the wrong thing.',
    how: ['Make it at least 44 pixels high and wide, or add padding around it.'] },
  { id: 'scan.frontend.text-small', title: 'Text too small to read on a phone', primary: 'frontend', also: [], severity: 'low', certainty: 'found', fix: 'guided', kind: 'measured',
    explain: 'This text is smaller than 12 pixels at a phone or tablet width.', why: 'Small text is hard to read on a small screen, especially for people with weak eyesight.',
    how: ['Raise the font size to at least 14 pixels for normal reading text.'] },
  { id: 'scan.frontend.contrast', title: 'Text that is hard to read against its background', primary: 'frontend', also: [], severity: 'medium', certainty: 'found', fix: 'guided', kind: 'measured',
    explain: 'The text colour is too close to the colour behind it, so it is hard to read.', why: 'People with weak eyesight, or anyone in bright light, may not be able to read this text.',
    how: ['Make the text darker or the background lighter, or the other way round, until the contrast reaches 4.5 to 1.'] },
  { id: 'scan.frontend.media-unsized', title: 'Picture with no size limit', primary: 'frontend', also: [], severity: 'low', certainty: 'possible', fix: 'guided', kind: 'measured',
    explain: 'This picture is wider than the space it sits in, or it has no width, height, or size limit written down.', why: 'A large picture can push the page wider than the screen, and a picture with no set size can make the page jump while it loads.',
    how: ['Add a maximum width of 100 percent and a height of auto, or write a width and height on the picture.'] },
];

/**
 * 3B-3: the one skill an AI-found bug uses. It is NOT in SCAN_SKILLS (and so not in `SKILLBOOK.scan` or the "What was checked" list),
 * because it is not an offline check. `scanSkillById` still finds it, so titles and explanations work everywhere. The `primary`
 * area is only a placeholder: an AI-found bug takes its area from PatchBay's own file-to-area rule, never from this or the AI.
 */
export const AI_FOUND_SKILL_ID = 'scan.ai.possible-bug';
export const AI_FOUND_SKILL: ScanSkill = {
  id: AI_FOUND_SKILL_ID, title: 'Possible (AI): a problem an AI model thinks it found', primary: 'frontend', also: [], severity: 'medium', certainty: 'possible', fix: 'explanation',
  explain: 'An AI model guessed that this line may be a bug. PatchBay checked that the quoted line is really in your file, but it cannot prove that the AI is right.',
  why: 'An AI can be wrong, and the reason it gives may not fit your code. Read the line yourself before you act on it.',
  how: ['Read the line shown and the lines around it, and decide for yourself whether it is a real problem.', 'Nothing changes unless you approve a change. Autopilot never applies a fix for this kind of finding.'],
};

/**
 * 3B-2: the Design upgrade item of a crew run (one optional last AI item that adds a template's CSS to one file). It is NOT an offline
 * check and is never found by a scan: the run makes one item for it when you pick a template. It is a `measured` skill, so the run
 * judges it like a visual fix: re-measured at 375, 768, and 1024 px and undone if anything gets worse.
 */
export const DESIGN_SKILL_ID = 'scan.frontend.design-upgrade';
export const DESIGN_SKILL: ScanSkill = {
  id: DESIGN_SKILL_ID, title: 'Design upgrade: add a style template to one file', primary: 'frontend', also: [], severity: 'low', certainty: 'found', fix: 'guided', kind: 'measured',
  explain: 'You picked a style template. The AI is asked to add its colours, fonts, and button style to one stylesheet or page.',
  why: 'A consistent look makes a page easier to read. A template changes the base look only: classes you wrote yourself keep their own style.',
  how: ['The page is measured at 375, 768, and 1024 px before and after the change.', 'If any kind of layout problem gets worse at any width, the change is undone. Whether you like the look is up to you, and Undo this run removes it.'],
};
