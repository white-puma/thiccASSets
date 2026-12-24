# API

The interface uses the same API that integrations will. It is described by an OpenAPI 3 document that the server makes from its own code, so it is always right for the version you run.

- **Browse it:** open `/api/docs` on your server while signed in, or use the link at the bottom of **Server**.
- **Download it:** `/api/docs/json`

> **API tokens arrive in version 0.6.** Until then the API accepts only the browser's own sign-in cookie, and addresses may change between 0.x releases. We do not recommend building integrations on it yet.

## Good to know

- Addresses start with `/api/v1`. Household records are under `/api/v1/households/{householdId}/…`.
- Each operation has an `x-access` field that says who may use it.
- Times are ISO 8601 in UTC.
- Prices are whole numbers of the smallest unit of the currency: `24950` is $249.50.
- `GET …/assets` takes the same search and filters as the Assets page, and answers with `total` and up to 200 assets at a time. Ask for more with `offset`.
- `POST …/assets/import/check` says what the rows of a spreadsheet would become, and `POST …/assets/import` adds them. `GET …/assets/export` gives every detail of the assets that a search finds.
- `POST …/assets/{id}/valuations` says what an asset was worth on a day. `currentValue` is the latest of those. An estimate is not in the answer: work it out from `purchasePrice`, `purchaseDate` and `depreciation`.
- `…/assets/{id}/links` has related assets, `…/insurance` has policies with what they cover, and `GET …/assets/copies` lists what may have been added twice.
- `isPrivate` on an asset means that only you can see it. Somebody else's private asset is a `404` for everybody. `POST …/assets/bulk` with the action `privacy` changes it for assets you added.
- `…/shares` says what each guest sees. A guest reads `GET …/shared`, and not `…/assets`. `…/views` has saved views, whose `filters` are what `GET …/assets` takes.
- `GET /me/deletion` says what deleting your account takes along. `POST` the same address with your password and the IDs of those households to do it.
- To add a photo or document, send the file itself to `POST …/assets/{assetId}/files?kind=photo&name=…` as `application/octet-stream`.
- Records with a `version` need it sent back with a change. If somebody else changed the record first, the answer is `409` with the code `conflict`.
- Errors all look alike. `code` is stable and `message` is for people:

  ```json
  {
    "error": {
      "code": "validation",
      "message": "Some of the details are not valid.",
      "fields": { "name": "…" }
    }
  }
  ```

- `404` can also mean that you do not belong to that household.
- `429` means too many requests. The limit is 600 a minute, and 10 in 5 minutes for sign-in.

`GET /healthz` needs no sign-in and answers `200` when the app and its database work.
