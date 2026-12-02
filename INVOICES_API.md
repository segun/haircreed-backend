# Invoices

Run `yarn migration:run` before deploying the invoice changes. The deployment
script also runs the migrations. Migration `004-invoices.sql` creates the
`Invoices` and `InvoiceSearchWords` tables without linking invoices to orders
or customer records.

Invoice generation saves the input, calculated line amounts and total, business
and customer details, and a snapshot of the payment instructions. The PDF is
rendered on demand and is never stored. Previously downloaded invoices created
before invoice persistence was added cannot be reconstructed by the portal.

All routes require authentication. ADMIN and SUPER_ADMIN can generate, list,
view, and download invoices. Only SUPER_ADMIN may edit a saved invoice.

| Method and path | Purpose |
| --- | --- |
| `POST /api/v1/invoices/generate` | Save a new invoice and return its PDF. The `X-Invoice-Id` response header identifies the saved invoice. `Idempotency-Key` may be supplied for safe retries with the same input. |
| `GET /api/v1/invoices` | Paginated history; supports `customer`, `item`, `invoiceNumber`, `invoiceDate`, `dateFrom`, `dateTo`, `totalAmount`, `page`, and `pageSize`. |
| `GET /api/v1/invoices/:id` | Return the saved invoice details. |
| `GET /api/v1/invoices/:id/pdf?version=1` | Regenerate the saved PDF. If supplied, `version` must match the saved version. |
| `PUT /api/v1/invoices/:id` | Replace editable details with the same fields as generation plus the current `version`. The version increments on save; stale edits return HTTP 409. |

History is queried and paginated in MySQL. Invoice dates and totals have B-tree
indexes; invoice numbers also have a unique index. Normalized suffixes of
customer details, item descriptions, and invoice numbers are stored in a
separate indexed table to support partial searches with prefix index lookups.
The invoice and search indexes are created or updated in the same transaction.
