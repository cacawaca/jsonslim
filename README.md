# jsonslim

![jsonslim: A huge JSON, small enough for a prompt](docs/cover.svg)

**A big JSON file does not fit into a prompt, and pasting the first page of it hides the fields that matter.**

[Русская версия](README.ru.md)

`orders.json` here is a 1.1 MB test file with 5,000 orders:

```console
$ jsonslim orders.json
Shape:
{
  page: int 1
  total: int 5000
  orders: array of 5,000 {
    id: int 1000..5999
    customer: email string, 19..22 chars, e.g. "customer0@mail.test"
    status: "paid" | "shipped" | "refunded"
    currency: "EUR" | "USD"
    total: number 0.99..500.97
    items: int 1..6
    created: date-time string "2025-06-15T15:06:40Z".."2025-07-06T11:00:40Z"
    coupon: "SPRING" | null (75%)
    refund_reason?: "damaged" | "late" | "wrong size" // in 4%
  }
}

2 of 5,000 real items of orders:
{"id":1000,"customer":"customer0@mail.test","status":"paid","currency":"EUR","total":0.99,"items":1,"created":"2025-06-15T15:06:40Z","coupon":"SPRING"}
{"id":1003,"customer":"customer357@mail.test","status":"paid","currency":"EUR","total":232.5,"items":4,"created":"2025-06-15T15:24:40Z","refund_reason":"damaged","coupon":null}
orders.json: ~287,880 tokens -> ~207 (estimate: bytes / 4)
```

The second sample is not random: it was picked because it shows the rare `refund_reason` key.

## Use

```bash
npx github:cacawaca/jsonslim data.json
curl -s https://registry.npmjs.org/express | npx github:cacawaca/jsonslim
```

Needs Node.js 20 or newer. No dependencies, no network, nothing is written to your files.

| Command | Result |
| :- | :- |
| `jsonslim data.json` | shape plus 2 real items of each of the largest arrays |
| `jsonslim shape data.json` | types, optional keys, ranges, enums, array lengths; `--json` for scripts |
| `jsonslim sample -n 3 data.json` | valid JSON with 3 items per array and long strings cut |
| `jsonslim table data.json` | **all** the data, arrays of objects written as tables |
| `jsonslim table --restore t.txt` | the table back to JSON |

## Tables: smaller, but nothing lost

```console
$ jsonslim table orders.json
jsonslim table v1 (cells split by |; empty = key absent; unquoted text = string; a line starting with = is one raw JSON item)
{"page":1,"total":5000,"orders":#1}
#1 rows=5000
id|customer|status|currency|total|items|created|refund_reason|coupon
1000|customer0@mail.test|paid|EUR|0.99|1|2025-06-15T15:06:40Z||SPRING
1001|customer119@mail.test|shipped|EUR|78.16|2|2025-06-15T15:12:40Z||null
```

The keys are written once, so these orders take 374 KB instead of 780 KB of minified JSON. Data with deep nesting gains much less: the npm registry document for `express` shrinks by about 5%.

`--restore` returns the same values, types, key order and number spelling (`1.50`, `12345678901234567890`), and keeps `null`, `""` and a missing key apart. Only whitespace and string escapes are normalised (`"\u0041"` becomes `"A"`). Every table is read back and compared before it is printed.

## Options

| Option | Effect |
| :- | :- |
| `-n, --items <n>` | items kept per array |
| `--max-string <n>` | cut longer strings in samples (default 200, or 120 without a mode) |
| `--max-keys <n>` | keys listed per object in a shape (default 40) |
| `--path data.items` | use one part only; `/a/b.c` (JSON Pointer) when keys contain dots |
| `--jsonl` | force JSON Lines; normally detected |
| `--pretty`, `--json`, `-q` | indent the output, machine-readable shape, no summary line |

Exit codes: 0 ok, 1 not valid JSON or not a valid table, 2 bad usage or unreadable file. UTF-8 and the UTF-16 files that PowerShell writes are both read.

From JavaScript: `import { parse, shape, describe, sample, toTable, fromTable } from 'jsonslim'`.

## Limits

- Token counts are UTF-8 bytes divided by 4. That is a rough guess; JSON often costs more than that.
- The shape describes the data in this file, not a contract: an "enum" is just the set of values that occurred (at most 8).
- An object with more than 20 similar rare keys, such as records keyed by id, is described once as `[50 different keys, ...]`. A long list of dependencies looks the same to jsonslim, so their names are not listed.
- Shapes and samples contain real values. Do not paste them if the data is private.
- The whole file is held in memory: 50 MB of ordinary records takes a few seconds. The limit is 510 MB, and nesting stops at 1,000 levels.

## Related

[TOON](https://github.com/toon-format/toon) is a full format for sending JSON to models, with SDKs in several languages; choose it when your own program builds the prompt. [quicktype](https://github.com/glideapps/quicktype) is the better choice when you want typed code from a sample.

<!-- family -->
## More tools

Small, no dependencies, one job each.

| | |
| :- | :- |
| **Saving tokens** | [bigreads](https://github.com/cacawaca/bigreads) · [cachebreak](https://github.com/cacawaca/cachebreak) · [codeskim](https://github.com/cacawaca/codeskim) · [ctxbill](https://github.com/cacawaca/ctxbill) · [schemabrief](https://github.com/cacawaca/schemabrief) · [abbench](https://github.com/cacawaca/abbench) |
| **Design** | [a11ypeek](https://github.com/cacawaca/a11ypeek) · [contrastfix](https://github.com/cacawaca/contrastfix) · [darkgap](https://github.com/cacawaca/darkgap) · [design-direction](https://github.com/cacawaca/design-direction) · [huekit](https://github.com/cacawaca/huekit) · [offgrid](https://github.com/cacawaca/offgrid) · [sloplook](https://github.com/cacawaca/sloplook) · [spriteproof](https://github.com/cacawaca/spriteproof) |
| **Safety** | [hiddenink](https://github.com/cacawaca/hiddenink) · [redactpipe](https://github.com/cacawaca/redactpipe) · [skillguard](https://github.com/cacawaca/skillguard) · [staylane](https://github.com/cacawaca/staylane) |
| **Code and agents** | [shiftbook](https://github.com/cacawaca/shiftbook) · [agentsync](https://github.com/cacawaca/agentsync) · [diffdesk](https://github.com/cacawaca/diffdesk) · [envgap](https://github.com/cacawaca/envgap) · [ghostimport](https://github.com/cacawaca/ghostimport) · [handoff](https://github.com/cacawaca/handoff) · [lazyscan](https://github.com/cacawaca/lazyscan) · [realapi](https://github.com/cacawaca/realapi) · [truexit](https://github.com/cacawaca/truexit) · [winwise](https://github.com/cacawaca/winwise) |
| **Building AI apps** | [anytoken](https://github.com/cacawaca/anytoken) · [fakellm](https://github.com/cacawaca/fakellm) · [jsonmend](https://github.com/cacawaca/jsonmend) · [mcpcheck](https://github.com/cacawaca/mcpcheck) · [mdchunk](https://github.com/cacawaca/mdchunk) · [minieval](https://github.com/cacawaca/minieval) · [sturdyfetch](https://github.com/cacawaca/sturdyfetch) |
| **Text and data** | [csvpeek](https://github.com/cacawaca/csvpeek) · [deslop](https://github.com/cacawaca/deslop) · [i18ngap](https://github.com/cacawaca/i18ngap) · [keepaccents](https://github.com/cacawaca/keepaccents) · [readmeproof](https://github.com/cacawaca/readmeproof) · [texttraps](https://github.com/cacawaca/texttraps) · [srtcheck](https://github.com/cacawaca/srtcheck) |
<!-- /family -->

## License

MIT
