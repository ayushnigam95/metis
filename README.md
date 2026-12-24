# Metis for LinkedIn

Metis collapses LinkedIn home feed posts by topic. The default **Metis Lite** classifier runs locally in JavaScript. Its text filters need no model download, API key, server, GPU or Chrome AI session. Image analysis uses about 10 MiB of bundled libraries and weights.

## Set up

1. Open `chrome://extensions` in desktop Chrome 148 or newer, enable **Developer mode**, click **Load unpacked** and choose this repository folder. For an existing installation, click **Reload**.
2. Refresh the [LinkedIn home feed](https://www.linkedin.com/feed/). Open Metis and select at least one topic. No filters are selected initially.
3. Leave **Classifier** on **Metis Lite**. The popup shows counts for checked and hidden posts currently tracked in the feed.

## Choosing a classifier

**Metis Lite** scores English phrases. One strong phrase or two distinct supporting terms trigger a preset. Repetition does not add points. Custom filters match all significant words in any order, with commas separating alternatives. For example, `cricket, Virat Kohli` matches either cricket or both Virat and Kohli. Use concrete terms. Lite can miss synonyms and can match incidental mentions or negation.

**Chrome AI** is optional for contextual classification. It needs a [supported device](https://developer.chrome.com/docs/ai/prompt-api#hardware-requirements) and an initial model download. Select it in the popup and click **Open setup tab** to monitor installation. After 60 seconds without a new percentage, Metis checks whether Chrome finished installation and retries once if the model became available. **Test Chrome AI** checks a sample job announcement. Switching back to Lite stops Metis requesting Chrome AI in the feed. Close any separate setup tab as well. Chrome controls downloads already in progress.

## Choose what to hide

- Select any combination of Hawabaaji, Marketing, HR, Job openings, Sales, Career updates and Events. Hover over a preset to read its definition. Marketing also covers feed cards with a standalone Promoted or Sponsored disclosure.
- Add up to 12 custom topics of up to 100 characters each. Use specific phrases such as “Paid coding bootcamp promotions”. Adding a topic selects it immediately. Uncheck it to keep it for later, or remove it entirely.
- Changes save automatically and refresh filtering in open LinkedIn tabs. Pausing restores all collapsed posts.
- **Show post** reveals an individual post until the card is replaced, the feed reloads or filters change. Metis never clicks LinkedIn’s native hide, report or unfollow controls.

## Images and Hawabaaji

**Hawabaaji** is an optional preset for engagement bait, vague self-promotion and exaggerated claims. For example, “Comment YES” and “Nobody believed in me, now I am a self-made millionaire” can match. This is a style heuristic and cannot verify whether a claim is true.

**Read image text and detect objects** is on by default in Lite. Turn it off for the lowest CPU and memory usage. Chrome AI mode uses post text only. The extension asks for access to LinkedIn’s image CDN (`*.licdn.com`) and uses a Chrome offscreen document to run OCR. It may re-fetch images from this CDN without cookies. Image data is processed on the device, with no external recognition service.

- Text matches take priority. For unmatched nearby posts including image-only cards, Metis checks up to three loaded images at least 160 × 100 pixels each. It skips known profile images and logos, limits files to 8 MiB and scales the longest side to at most 960 pixels for analysis.
- English OCR reads graphics and screenshots. If fewer than 16 characters of text are recognized, MobileNet estimates a dominant ImageNet object label. Try custom topics such as `cat, dog`. It cannot identify individuals, infer a whole scene reliably or recognize arbitrary new categories. Small lettering, unfamiliar graphics and ambiguous photos can lead to misses or incorrect labels.
- Images are processed one at a time across tabs. Up to 40 results are cached in memory. The offscreen document closes after 45 seconds of inactivity. An image match displays **(image)** next to the topic. If analysis fails the post stays visible unless other evidence matches.
- `background.js` coordinates the queue and `vision.js` runs the bundled models. See [dependency details](vendor/NOTICE.md).

## How it works

- `manifest.json` loads the extension on www.linkedin.com so it can handle navigation into and out of the home feed without a full page reload. Filtering runs on `/feed/`, `/feed/foryou/`, `/feed/network/` and `/feed/following/`. Navigating to a standalone post or profile restores collapsed cards.
- `popup.html`, `popup.css` and `popup.js` manage topic selection and store preferences in Chrome local extension storage.
- `content.js` observes new posts and checks cards near the viewport, one at a time. Changing filters cancels the previous run. Lite compiles its phrase index once per filter selection. Only Chrome AI mode clones a model session per post.
- `lite.js` implements the weighted phrase classifier and custom word matching.
- `filters.js` defines the topics and asks the model for one matching category ID or zero for no match. `content.css` styles the collapsed row and setup prompt.

Metis makes no external inference requests. It keeps up to 100 recent classification results in memory per run. It does not save post text to disk. The collapsed row is part of the page DOM, so scripts on LinkedIn can see its topic label.

## Limitations and testing

Classification is approximate. Posts remain visible until classified, and missing text, unavailable AI or invalid output leave them visible. Metis reads up to 4,000 characters from the available post body. It does not expand truncated posts, read videos or intentionally classify comments. LinkedIn layout changes can affect detection.

Run the unit tests with Node.js 22 or newer from this directory.

```sh
node --test tests/*.cjs
```

To check a live installation, select a topic visible in your feed, verify the matching row and **Show post**, then scroll to load more posts. Add a custom topic, pause filtering, and verify that the original cards reappear. Check the popup for the selected classifier and its status.

## Connection checks

After updating the unpacked extension, reload Metis at `chrome://extensions`. Allow access to www.linkedin.com. Metis uses Chrome's scripting permission to reconnect to existing LinkedIn tabs. Open the popup on the home feed and choose **Highlight detected posts** to outline readable cards for five seconds. The popup distinguishes a disconnected tab, no detected cards, unreadable cards and zero matches.

With Playwright and its Chromium browser installed for development, run `node --test tests/browser/reconnect.cjs` to test reconnection on a simulated list layout. It uses a temporary extension copy and profile.
