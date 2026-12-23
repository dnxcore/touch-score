https://github.com/user-attachments/assets/5168ff45-22f3-4884-9652-16c67d460989

# Touch Score

Hear which kind of Stellar action comes next, replay any step by keyboard, and check its record on Testnet.

**Live page:** <https://dnxcore.github.io/touch-score/> (nothing to install)

**Demo video:** [docs/touch-score-demo.mp4](docs/touch-score-demo.mp4) (1:55, the same as the player at the top)

Touch Score plays a sequence of real Stellar Testnet operations as rhythms: each action type has its own pattern of short and long pulses, the same step is always named in plain text, and every step links to its operation and transaction.

![Lesson 2 in Touch Score: two account data steps and a contract call, with the third step selected and its record shown](docs/screenshot.png)

## Who it is for

Blind and low-vision people learning to build on Stellar, and the instructors teaching them.

The situation it is designed around: an instructor points to the first new kind of action in an activity list, and a student reading the rows one at a time by screen reader has to find it. **This is a design hypothesis. We have not observed it in a class, and nobody blind has tried Touch Score yet.**

## What it does

- **Plays a lesson that is checked first.** Press Play and the app reads each operation and its transaction again from Testnet Horizon. It plays only if every record matches the lesson: same IDs, types and source account, one operation per transaction, later ledger and later sequence number at every step.
- **Gives each action type a rhythm.** 13 types have their own pattern. Any other type keeps its exact Horizon label and uses one clearly different low sound.
- **Works from the keyboard and a screen reader.** Each step is a button, each finished sound is announced (this can be turned off), and every pattern is also written as words.
- **Finds the change.** Jump to the next step that differs, or take the listen-and-answer check, which hides the names until you answer.
- **Plays your own records.** Paste a transaction hash, account, ledger number or operation ID.
- **Lets an instructor build a lesson.** Pick steps from any source and share one link. There is no server: the link holds the operation references, and they are read again when opened.
- **Names smart contract calls.** The function and its events are shown with the step.
- **Never blurs where data came from.** A fresh read, a dated recording, an unreachable source and a failed check each look and read differently. The recording opens only when you ask for it.

## How to run

Needs Node 22.18 or later. No keys, wallet, account or environment variables.

```bash
npm ci
```

```bash
npm start
```

Then open <http://localhost:5173>.

A short tour:

1. Press **Play** on Lesson 1. Two steps sound alike, the third does not.
2. Open **Lesson 2** and press **Find the change** (or `C`). It lands on a contract call.
3. Press **Listen and answer**.
4. Open **Look up your own** and paste `6389048` (a ledger number).

## Check it on Testnet

The lessons were written by this project from one throwaway account, [`GC3MKADC…GR5A`](https://stellar.expert/explorer/testnet/account/GC3MKADCN4Z66Q7WHASZ6HX7BT5EAUVZEI3ESK2DGK55L6HGRGOAGR5A), funded by the free faucet.

| Step | Operation | Transaction |
|---|---|---|
| Set account data | [27516476781006849](https://horizon-testnet.stellar.org/operations/27516476781006849) | [03c2227b…](https://stellar.expert/explorer/testnet/tx/03c2227bd6ee3938f084bbc403144dd3fe10e2680db5df45dd27b93d7dc8a3f5) |
| Set account data | [27516481076019201](https://horizon-testnet.stellar.org/operations/27516481076019201) | [56db2397…](https://stellar.expert/explorer/testnet/tx/56db2397b8a227cb2a97874bc880c7ce0601d1e5f1a66abcd93109790ce88168) |
| Advance account counter (`bump_sequence`) | [27516485370908673](https://horizon-testnet.stellar.org/operations/27516485370908673) | [4ebc56ca…](https://stellar.expert/explorer/testnet/tx/4ebc56ca38ce49f4b31296685389610f0ef8b80bd170ca306d97a50c65b0ea86) |
| Contract call: `transfer` of 1 stroop to itself on the XLM asset contract | [27516489665982465](https://horizon-testnet.stellar.org/operations/27516489665982465) | [6cdc1b5e…](https://stellar.expert/explorer/testnet/tx/6cdc1b5e17d63d7bf0bec62af94e3486c06ba4f2ea97420dfa3f126ff8d0ca63) |

Lesson 1 is the first three rows. Lesson 2 is rows one, two and four. The "Public example" tab plays ledger 6389048, which this project did **not** create.

To run the app's own checks against the live network (read-only, no key):

```bash
npm run verify
```

## The rhythms

`●` is short, `▬` is long.

| Action | Rhythm | Action | Rhythm |
|---|---|---|---|
| Payment | ● | Change account settings | ▬ ▬ |
| Account data change | ● ● | Merge account | ▬ ▬ ● |
| Advance account counter | ● ● ▬ | Trustline permissions | ▬ ● ● ● |
| Create account | ▬ ● | Sell offer | ● ▬ |
| Change trustline | ▬ ● ▬ | Buy offer | ● ▬ ● |
| Path payment, fixed send | ● ● ● | Path payment, fixed receive | ● ● ● ▬ |
| Smart contract operation | ● ▬ ▬ | Any other type | ▬ ▬ ▬ (low, rough) |

## How it is built

A static TypeScript page. The browser talks to two public Testnet services and nothing else; a content security policy enforces that.

| Path | What is there |
|---|---|
| `src/core/` | Record parsing, lesson verification, rhythms, player, links, lookup. No DOM. |
| `src/audio/` | Web Audio playback |
| `src/ui/` | The page |
| `src/lessons/` | Lesson references and the dated recording |
| `scripts/` | Write the lessons; check them |
| `tests/`, `e2e/` | Unit tests; browser tests of the built app |

It reads from [Horizon](https://developers.stellar.org/docs/data/apis/horizon) and, for contract events, [Stellar RPC](https://developers.stellar.org/docs/data/apis/rpc). It holds no keys, signs nothing and sends nothing. Memos and account data values are never shown. Anything from the network or a shared link is checked and inserted as text.

## Tests

```bash
npx playwright install chromium
```

```bash
npm run check
```

That runs the type check, 46 unit tests, the build and 19 browser tests (including automated accessibility scans in light and dark). The tests replay responses recorded from Testnet, so they need no network.

## Related work and evidence

Turning a chain into sound is not new. [Stellar Wind](https://github.com/remarcable/stellar-wind) plays live Stellar activity as music pitched by amount, [BitListen](https://www.bitlisten.com/) does the same for Bitcoin, and [Symphony of Blockchains](https://www.iog.io/news/symphony-of-blockchains) sonifies Bitcoin transaction timing. Those are for listening to a network. Touch Score is for answering a question about one sequence: which *kind* of action changed, and where is its record.

On need, the research points both ways:

- Screen readers present tables one item at a time, which makes patterns hard to spot ([Gonzalez Penuela et al., 2025](https://arxiv.org/html/2510.14267v2), a study of touchscreen tables, not of code or Stellar).
- In a study of screen-reader users, only about half of 106 found data sonification at least somewhat beneficial, and it helped more with overviews than with detail ([Sharif et al., W4A 2025](https://faculty.washington.edu/wobbrock/pubs/w4a-25.01.pdf)).
- Visually impaired people tend to listen to speech faster than sighted people ([Bragg et al., 2021](https://microsoft.com/en-us/research/?p=763981)), so hearing each row read out may already be quick enough.

That is why the sound never stands alone here. Whether it helps anyone learn is an open question that only trying it with blind learners can answer.

## Limits

- Not tried with blind learners, and not an accessibility certification. Screen reader behaviour has not been checked with VoiceOver, NVDA or JAWS.
- Testnet only. A [Testnet reset](https://developers.stellar.org/docs/networks) erases the lesson records; `npm run author-lesson -- --force` writes new ones.
- Stellar RPC keeps about a week of transactions. For Lesson 2's contract call the app then shows the **event** copy saved on 23 December, outlined and labelled as not read just now. For other older calls, events show as no longer available. The call, function name and balance changes still come from Horizon.
- A lookup shows at most 20 account operations or 30 ledger operations, and only successful ones. Contract addresses (`C…`) cannot be looked up.
- 13 types have their own rhythm; learning them takes practice.
- A shared lesson's title and choice of steps are its author's. The app checks that the records exist and match, not that the lesson is accurate.

## License

[MIT](LICENSE)
