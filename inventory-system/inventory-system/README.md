# Stockroom — Inventory Management System

A small full-stack inventory management app.

- **Backend:** Python + Flask + SQLite (REST API)
- **Frontend:** plain HTML, CSS, and JavaScript (no build step, no frameworks)

## Features

- Product catalog with SKU, category, quantity, reorder level, unit price, supplier
- Add / edit / delete products
- Stock In / Stock Out adjustments, each recorded in a movement log
- Dashboard with total SKUs, units on hand, total stock value, and a reorder queue
- Search by name/SKU, filter by category, filter to low-stock items only
- Full stock movement history (Stock Log view)

## Project structure

```
inventory-system/
├── backend/
│   ├── app.py            Flask app + REST API + SQLite setup
│   ├── requirements.txt
│   └── inventory.db      created automatically on first run
└── frontend/
    ├── index.html
    ├── style.css
    └── script.js
```

## Running it

1. **Install dependencies** (Python 3.9+ recommended):

   ```bash
   cd backend
   pip install -r requirements.txt
   ```

2. **Start the server:**

   ```bash
   python app.py
   ```

   This creates `inventory.db` (seeded with a handful of sample products the
   first time it runs) and starts the app at **http://127.0.0.1:5000**.

3. Open **http://127.0.0.1:5000** in your browser. Flask serves the
   frontend directly, so there's nothing else to run — one server, one URL.

To start over with a fresh database, stop the server and delete
`backend/inventory.db`; it will be recreated (with sample data) on the next run.

## API reference

All endpoints are under `/api` and return JSON.

| Method | Endpoint                        | Description                                  |
|--------|----------------------------------|-----------------------------------------------|
| GET    | `/api/products`                  | List products. Query params: `search`, `category`, `low_stock=true` |
| GET    | `/api/products/<id>`             | Get a single product                          |
| POST   | `/api/products`                  | Create a product                              |
| PUT    | `/api/products/<id>`             | Update a product's details                    |
| DELETE | `/api/products/<id>`             | Delete a product                              |
| POST   | `/api/products/<id>/adjust`      | Adjust stock: `{ "change": 5, "reason": "..." }` (negative to remove) |
| GET    | `/api/categories`                | List distinct categories                      |
| GET    | `/api/logs`                      | Recent stock movements (`?limit=50`)          |
| GET    | `/api/stats`                     | Dashboard summary (totals, low-stock items)   |

### Example: create a product

```bash
curl -X POST http://127.0.0.1:5000/api/products \
  -H "Content-Type: application/json" \
  -d '{"sku":"SKU-1010","name":"Desk Lamp","category":"Office Supplies","quantity":20,"reorder_level":5,"unit_price":12.99,"supplier":"BrightCo"}'
```

### Example: record a sale (stock out)

```bash
curl -X POST http://127.0.0.1:5000/api/products/1/adjust \
  -H "Content-Type: application/json" \
  -d '{"change": -2, "reason": "Sold"}'
```

## Notes

- Stock can never go negative — the API rejects an adjustment that would
  cause that (400 response).
- SKUs must be unique; creating or renaming to a duplicate SKU returns 409.
- The dev server (`app.run(debug=True)`) is for local use only. For a real
  deployment, run it behind a production WSGI server (gunicorn, waitress, etc.)
  and swap SQLite for a networked database if multiple people will write to
  it concurrently.
