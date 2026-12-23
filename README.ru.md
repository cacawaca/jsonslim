# jsonslim

![jsonslim: большой JSON, который помещается в промпт](docs/cover.svg)

**Большой JSON не влезает в промпт, а если вставить только начало, модель не увидит самые важные поля.**

[English version](README.md)

Здесь `orders.json` это тестовый файл на 1,1 МБ с 5000 заказов:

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

Второй пример выбран не случайно: в нём есть редкий ключ `refund_reason`.

## Запуск

```bash
npx github:cacawaca/jsonslim data.json
curl -s https://registry.npmjs.org/express | npx github:cacawaca/jsonslim
```

Нужен Node.js 20 или новее. Зависимостей нет, в сеть программа не ходит и ваши файлы не меняет.

| Команда | Что получится |
| :- | :- |
| `jsonslim data.json` | структура и по 2 настоящих элемента из самых больших массивов |
| `jsonslim shape data.json` | типы, необязательные ключи, диапазоны, наборы значений, длины массивов; `--json` для скриптов |
| `jsonslim sample -n 3 data.json` | корректный JSON: по 3 элемента на массив, длинные строки обрезаны |
| `jsonslim table data.json` | **все** данные, массивы объектов записаны таблицами |
| `jsonslim table --restore t.txt` | из таблицы обратно в JSON |

## Таблицы: короче, но без потерь

```console
$ jsonslim table orders.json
jsonslim table v1 (cells split by |; empty = key absent; unquoted text = string; a line starting with = is one raw JSON item)
{"page":1,"total":5000,"orders":#1}
#1 rows=5000
id|customer|status|currency|total|items|created|refund_reason|coupon
1000|customer0@mail.test|paid|EUR|0.99|1|2025-06-15T15:06:40Z||SPRING
1001|customer119@mail.test|shipped|EUR|78.16|2|2025-06-15T15:12:40Z||null
```

Ключи записаны один раз, поэтому эти заказы занимают 374 КБ вместо 780 КБ минифицированного JSON. На данных с глубокой вложенностью выигрыш гораздо меньше: описание пакета `express` из реестра npm сокращается примерно на 5%.

`--restore` возвращает те же значения, типы, порядок ключей и запись чисел (`1.50`, `12345678901234567890`), а `null`, `""` и отсутствующий ключ не путаются. Меняются только пробелы и способ экранирования строк (`"\u0041"` станет `"A"`). Перед выводом каждая таблица читается обратно и сравнивается с исходными данными.

## Параметры

| Параметр | Что делает |
| :- | :- |
| `-n, --items <n>` | сколько элементов оставить в массиве |
| `--max-string <n>` | обрезать более длинные строки в примерах (по умолчанию 200, без режима 120) |
| `--max-keys <n>` | сколько ключей объекта показывать в структуре (по умолчанию 40) |
| `--path data.items` | взять только часть; если в ключах есть точки, подойдёт JSON Pointer: `/a/b.c` |
| `--jsonl` | считать вход JSON Lines (обычно определяется само) |
| `--pretty`, `--json`, `-q` | отступы в выводе, структура для скриптов, без итоговой строки |

Коды возврата: 0 всё в порядке, 1 некорректный JSON или повреждённая таблица, 2 неверные параметры или файл не читается. Понимает UTF-8 и UTF-16, в котором сохраняет файлы PowerShell.

## Ограничения

- Число токенов это байты UTF-8, делённые на 4. Оценка грубая, на практике JSON часто обходится дороже.
- Структура описывает данные именно этого файла. «Набор значений» это просто то, что в нём встретилось (не больше 8 вариантов).
- Объект, где больше 20 похожих редких ключей (например, записи по id), описывается один раз: `[50 different keys, ...]`. Длинный список зависимостей выглядит для программы так же, и их названия она не перечислит.
- В структуре и примерах видны настоящие значения. Не вставляйте их в чат, если данные закрытые.
- Файл целиком загружается в память: 50 МБ обычных записей обрабатываются за несколько секунд. Предел 510 МБ и 1000 уровней вложенности.

## Похожие инструменты

[TOON](https://github.com/toon-format/toon) это полноценный формат для передачи JSON моделям с библиотеками для разных языков. Он удобнее, если промпт собирает ваша программа. Если по примеру JSON нужны типы в коде, возьмите [quicktype](https://github.com/glideapps/quicktype).

<!-- family -->
## Другие инструменты

Маленькие, без зависимостей, каждый делает одно дело.

| | |
| :- | :- |
| **Экономия токенов** | [bigreads](https://github.com/cacawaca/bigreads) · [cachebreak](https://github.com/cacawaca/cachebreak) · [codeskim](https://github.com/cacawaca/codeskim) · [ctxbill](https://github.com/cacawaca/ctxbill) · [schemabrief](https://github.com/cacawaca/schemabrief) · [abbench](https://github.com/cacawaca/abbench) |
| **Дизайн** | [a11ypeek](https://github.com/cacawaca/a11ypeek) · [contrastfix](https://github.com/cacawaca/contrastfix) · [darkgap](https://github.com/cacawaca/darkgap) · [design-direction](https://github.com/cacawaca/design-direction) · [huekit](https://github.com/cacawaca/huekit) · [offgrid](https://github.com/cacawaca/offgrid) · [sloplook](https://github.com/cacawaca/sloplook) · [spriteproof](https://github.com/cacawaca/spriteproof) |
| **Безопасность** | [hiddenink](https://github.com/cacawaca/hiddenink) · [redactpipe](https://github.com/cacawaca/redactpipe) · [skillguard](https://github.com/cacawaca/skillguard) · [staylane](https://github.com/cacawaca/staylane) |
| **Код и агенты** | [shiftbook](https://github.com/cacawaca/shiftbook) · [agentsync](https://github.com/cacawaca/agentsync) · [diffdesk](https://github.com/cacawaca/diffdesk) · [envgap](https://github.com/cacawaca/envgap) · [ghostimport](https://github.com/cacawaca/ghostimport) · [handoff](https://github.com/cacawaca/handoff) · [lazyscan](https://github.com/cacawaca/lazyscan) · [realapi](https://github.com/cacawaca/realapi) · [truexit](https://github.com/cacawaca/truexit) · [winwise](https://github.com/cacawaca/winwise) |
| **Разработка ИИ-приложений** | [anytoken](https://github.com/cacawaca/anytoken) · [fakellm](https://github.com/cacawaca/fakellm) · [jsonmend](https://github.com/cacawaca/jsonmend) · [mcpcheck](https://github.com/cacawaca/mcpcheck) · [mdchunk](https://github.com/cacawaca/mdchunk) · [minieval](https://github.com/cacawaca/minieval) · [sturdyfetch](https://github.com/cacawaca/sturdyfetch) |
| **Тексты и данные** | [csvpeek](https://github.com/cacawaca/csvpeek) · [deslop](https://github.com/cacawaca/deslop) · [i18ngap](https://github.com/cacawaca/i18ngap) · [keepaccents](https://github.com/cacawaca/keepaccents) · [readmeproof](https://github.com/cacawaca/readmeproof) · [texttraps](https://github.com/cacawaca/texttraps) · [srtcheck](https://github.com/cacawaca/srtcheck) |
<!-- /family -->

Лицензия: MIT
