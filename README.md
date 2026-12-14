# Holiday planner

A static site for planning a holiday as a sequence of destinations on a continuously scrolling calendar.

## Run locally

You need Node 22 or later and Python 3. There is nothing to install, but the theme and fonts load from the internet.

```sh
npm start
```

Open <http://localhost:8000>. The command builds the site into `dist/` and serves it; run it again after changing anything in `site/` or `holidays/`. Without Python, run `npm run build` and serve `dist/` with any static web server (opening the HTML file directly will not work).

Run the tests with `npm test`.

## Plan a holiday

The site opens on a published holiday if you have no draft yet. Choose **New** to start your own, or **Edit a copy** to start from the published one.

A holiday never has gaps, so changing one destination adjusts its neighbours:

| On the calendar | In the list | What happens |
| --- | --- | --- |
| Drag the right edge | Change the end date | The stay changes length and later destinations move |
| Drag the left edge | Change the start date | Days are traded with the previous destination |
| Drag the middle | Change the previous destination's end date | It moves with everything after it, and the previous stay stretches or shrinks |
| Drag the middle of the first destination | Change the first start date | The whole holiday moves |

- Neighbouring destinations share the travel day. Turn on **Overnight journey here** if you arrive the day after you leave.
- Click a destination on the calendar to jump to its name in the list. Press Escape to cancel a drag.
- The calendar stops at any week. Turn on **Snap to months** to make it settle on the start of a month.
- There is one draft, saved in your browser. Export it to keep it or move it elsewhere.

## Add a holiday to your calendar app

Choose **Export to calendar (ICS)** and import the file into Google Calendar, Apple Calendar, Outlook or similar. Each destination becomes an all-day event, so both destinations appear on a shared travel day. This works for published holidays too.

The file is a snapshot. If your plans change, export and import it again: many apps update the existing events as long as the holiday has the same name, but removed destinations have to be deleted by hand.

## Publish a holiday

1. Choose **Export** and move the downloaded file into `holidays/`.
2. Commit and push to `main`. The site rebuilds and the holiday appears in the **Holiday** dropdown.

To change a published holiday, select it, choose **Edit a copy**, export it, and replace the old file. The file name comes from the holiday name. Delete `holidays/example-portugal-and-spain.json` when you no longer want the example.

The build stops with a message if a holiday file is invalid, leaving the live site as it was.

## Use with Claude in Chrome

Every control has a unique accessible name, such as "Lisbon start date", "Remove Porto" or "Drag to change Porto end date", and calendar days are named by full date. Confirmations appear in the page because browser pop-ups block the extension. Setting dates in the list is more reliable than dragging. Keep these names when changing the UI.

## Design

The look comes from the [Neon Riviera](https://github.com/damiante/design/tree/v1.0.0/neon-riviera) design system, loaded from a CDN at a pinned tag. To upgrade, change the tag in `site/index.html`, `CLAUDE.md` and here. `site/style.css` holds only layout and the parts the system lacks.

## Set up GitHub Pages

Push this folder to a GitHub repository with `main` as its branch, then set **Settings > Pages > Source** to **GitHub Actions**. If the first deployment ran before you changed that setting, run it again from the Actions tab.

Anything you publish can be read by anyone who can open the site, so think about whether you want your travel dates public.
