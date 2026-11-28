# Mental Math Trainer

A Zetamac-style arithmetic trainer for iPhone and Mac. Play a 120-second round with the default Zetamac settings, then review every question slowest first with the fastest mental method shown as verified steps. Speed is tracked per trick type, and a drill mode asks only the types you choose (by default your three slowest).

The full specification is in [PLAN.md](PLAN.md).

## Run and build

```bash
npm install
npm run dev        # http://localhost:5173 (add ?dur=15 for 15-second rounds while testing)
npm test           # unit tests, including all 21,780 questions through the trick engine
npm run build      # production build in dist/
npm run preview    # serve the production build at http://localhost:4173
```

`npm run typecheck` and `npm run lint` check the code. `npm run gen:icons` regenerates the PNG icons from `public/favicon.svg`.

The `?dur=` switch exists only in development builds.

## Install

The app is hosted at **https://alexander-the-sufficient.github.io/math-trainer/**. Every push to `main` rebuilds and republishes it (`.github/workflows/deploy.yml`: tests, lint, build, then GitHub Pages).

- **iPhone:** open the URL in Safari → Share → Add to Home Screen. Always start it from the home-screen icon: the installed app keeps its own storage, and Safari can clear a normal tab's storage after seven days without a visit.
- **Mac:** Safari → File → Add to Dock, or in Chrome use the install icon in the address bar. Or just use it in a browser tab.

After the first visit the app works offline. A new version is downloaded in the background the next time the app is opened online and runs from the launch after that. On iPhone, close the app from the app switcher and open it again.

## Keys

- Home: Enter or Space starts a round.
- Round: digits, Backspace, Delete clears, Escape leaves (the round is discarded).
- Drill hint: Space or Enter continues.

In a drill, a question still unanswered after 10 seconds stops the clock and shows the answer and the method. It counts as 10 s for that type's average but not toward the score. Normal rounds never show hints.
- Review: Enter plays again, Escape goes home.

On a phone the on-screen keypad is used instead.

## Sync between devices

Rounds sync through a private GitHub repository that you own. Nothing else is involved: no server and no account besides GitHub.

1. Create a **private** repository for the data (for example `math-trainer-data`) and tick "Add a README file" so it is not empty.
2. Create a **fine-grained personal access token** at GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens:
   - Repository access: *Only select repositories* → the data repository.
   - Permissions: *Contents: Read and write* (Metadata: Read-only is added automatically).
   - Expiration: the longest offered. When it expires, the app shows "token invalid or expired"; create a new token and connect again.
3. In the app on each device, open the sync line at the bottom of Home, enter the repository as `owner/name` and paste the token.

How it works: each device writes only its own files, `rounds/<deviceId>_<YYYY-MM>.json`, one per month, so devices never overwrite each other. A device uploads its new rounds after every round and downloads the other device's files when they change. Sync runs when the app opens, after each round, when the app comes back to the foreground, and from "Sync now". Offline, everything works from local data and syncs later.

The token is stored only in that device's browser storage and is sent only to `api.github.com`. It can do nothing beyond that one repository.

## Data

- Every round is stored locally in IndexedDB as raw data: the operands and time in milliseconds of each answer, and how many wrong digits were typed. Trick types, averages and trends are computed from that when needed, so improving a rule later re-tags all history.
- Local data belongs to the URL the app is served from. Moving the app to a different URL starts with empty local data; connecting sync there downloads the history again.
- Disconnecting sync keeps all rounds on the device.

## Layout

```
src/core/   pure TypeScript: question generator, trick engine (rules/), round engine,
            stats, storage, GitHub sync. No DOM or React; fully unit-tested.
src/ui/     React screens and components.
reference/  the runnable prototype the trick rules were ported from.
```
