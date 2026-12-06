# Mock scenarios, empty results and paging

A route's own status, headers and body are its default answer, called **Data**. Add **scenarios** for everything else the real system can do.

## Scenarios

- Add one with **Add scenario**, **Add "No data"** (copies the response as an empty report: same root element, nothing inside) or **Add standard failures** (404, 429, 500, 503).
- The radio button marks the **Active** scenario, which answers every call.
- Per call, without editing: `?mockScenario=No data` or header `X-Mock-Scenario: No data`. `default` or `data` selects the route's own answer.
- `?mockStatus=503` (or `X-Mock-Status`) changes the status and `?mockDelay=2000` (or `X-Mock-Delay`, up to 10000 ms) the delay of any call.
- Order of choice: per-call request, then a scenario whose conditions match, then the Active scenario, then the default.

## Conditions

A scenario with conditions answers automatically when all hold. Sources: query value, header, JSON body field (dotted path), XML tag (first match) or path parameter. Operators: is, is not, contains, is present, is missing (case-insensitive).

Example: a Workday report returns data normally, but the scenario "No data" has the condition *XML tag Worker_ID is 0* and answers with the empty `<wd:Report_Data/>`.

## Paging

Tick **Paging**, pick **Offset and limit** (`?offset=100&limit=100`) or **Page number** (`?page=2&pageSize=100`), set the total and default page size. Put one record inside `{{#each records}} ... {{/each}}`; `{{@n}}` is the record number (`{{@index}}` starts at 0). Also `{{page.total}}`, `{{page.count}}`, `{{page.hasMore}}`, `{{page.number}}`, `{{page.nextOffset}}`, `{{page.offset}}`, `{{page.limit}}`, `{{page.pages}}`. Past the last record, the scenario marked **Empty result** answers. Period-based reports use conditions on the date parameters instead.
