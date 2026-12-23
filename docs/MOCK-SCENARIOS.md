# Mock scenarios, empty results and paging

A route's own status, headers and body are its default answer, called **Data**. Add **scenarios** for everything else the real system can do.

## Examples

- Add one with **Add example**, **Add "No data"** (copies the response as an empty report: same root element, nothing inside) or **Add common errors** (404, 429, 500, 503).
- The radio button marks the **Active** example, which answers every call.
- Per call, without editing: `?mockScenario=No data` or header `X-Mock-Scenario: No data`. `default` or `data` selects the route's own answer.
- `?mockStatus=503` (or `X-Mock-Status`) changes the status and `?mockDelay=2000` (or `X-Mock-Delay`, up to 10000 ms) the delay of any call.
- Order of choice: per-call request, then a scenario whose conditions match, then the Active scenario, then the default.

## Conditions

A scenario with conditions answers automatically when all hold. Sources: query value, header, JSON body field (dotted path), XML tag (first match) or path parameter. Operators: is, is not, contains, is present, is missing (case-insensitive).

Example: a Workday report returns data normally, but the scenario "No data" has the condition *XML tag Worker_ID is 0* and answers with the empty `<wd:Report_Data/>`.

## Paging

Tick **Paging**, pick **Offset and limit** (`?offset=100&limit=100`) or **Page number** (`?page=2&pageSize=100`), set the total and default page size. Put one record inside `{{#each records}} ... {{/each}}`; `{{@n}}` is the record number (`{{@index}}` starts at 0). Also `{{page.total}}`, `{{page.count}}`, `{{page.hasMore}}`, `{{page.number}}`, `{{page.nextOffset}}`, `{{page.offset}}`, `{{page.limit}}`, `{{page.pages}}`. Past the last record, the scenario marked **Empty result** answers. Period-based reports use conditions on the date parameters instead.

## Making a mock from a sample

Paste a real response in New → From a sample response (or press **Mock this response** in Requests). Check each field's type, choose the number of records, and create. Fake-data values you can also type by hand in any body: `{{$name}}` (optionally `{{$name english}}`, `spanish`, `french`, `japanese`, `indian`; `mixed` picks one language per name; names, e-mails, cities and phone numbers follow the language), `{{$firstName}}`, `{{$lastName}}`, `{{$email}}`, `{{$company}}`, `{{$city}}`, `{{$phone}}`, `{{$date 2025-01-01 2025-12-31}}`, `{{$amount 10 5000 2}}`, `{{$int 1 99}}`, `{{$pick Open|Closed}}`, `{{$guid}}`. Inside `{{#each records}}…{{/each}}`, `{{@n}}`/`{{@n:6}}` is the record number and `{{@comma}}` is a comma except after the last record. Tick **Same data every call** to get identical results each time.

## Field rules (optional)

A sample shows what a response looks like, not which fields are required. **Field rules** let you say so, per field, and only where you know it. Everything starts as “none”.

- **On the sample screen** tick **Use field rules**. Each field gets a **Data type** (Any by default), **Required**, **Null ok** (the field may be null or empty) and **Min** / **Max** length. **Suggest from the sample** fills in what the values suggest: the type, Required for a field that was in every record, Null ok for a field that was ever empty. The “In sample” column (for example `2/3`) shows how often a field appeared. You decide; a sample cannot prove a field is required.
- **On a route** the **Field rules** button opens the rules saved with it. You can also create them there from a pasted sample, for a route made by hand. Only field names and your rules are saved, never the sample's values.
- **In the fake data** a length range limits names, e-mails, text and similar fields, **Null ok** makes a field empty about one time in five, and a changed data type changes what is generated. IDs with a prefix, dates and amounts keep their own format. Fields that were only in some of the sample's records are in every generated record.
- **Check a response**: paste a real response in the rules window. It lists each problem: missing (required), empty (required but not null ok), wrong type, too long, too short, and fields that have no rule. The check happens in the page; nothing is sent anywhere. Dates are checked as real calendar days, and a number written as text (`"1000"`) counts as a whole number.
- **Copy as JSON Schema** (JSON samples) gives the rules to other tools. A number that the sample wrote as text stays text, with a pattern.

You can use the same filters in any body by hand: `{{$name ~max=12}}` cuts to 12 characters, `{{$pick a|b ~min=8}}` pads to 8, `{{$name ~null=20}}` gives nothing (JSON `null`, an empty XML element) one time in five.

## Request filters (optional)

A mock cannot look anything up, so by default the answer does not depend on the query parameters of a call. **Request filters** (the button next to Field rules on every route) say what a parameter does. They work for any parameter name and any field name: nothing is built in.

- **Only these values** (per parameter): other values get the example you choose, or a 400 that names the allowed values. **Required** refuses a call without the parameter.
- **Put the value in the answer**: the value of the parameter is written into the listed fields (every field with that name, XML or JSON; a number stays a number).
- **Date range**: a start parameter and an end parameter. The listed date fields in the answer get a moment inside the range. A date or a timestamp is accepted, with milliseconds or microseconds and a time zone; a date alone as the end means the whole day; with only one end the range is one day from it. The new moments are written in the time zone of the request and with the number of decimals of the sample. The same request gives the same dates.
- A timestamp that cannot be read gets a 400 that says which parameter is wrong.
- **Add from last call** reads the parameter names from the latest call in the request log (names and, for display only, the value seen; values are not saved).

A parameter with nothing set is ignored. Field names match the local name, so `wd:updatedmoment` and `updatedmoment` are the same.

