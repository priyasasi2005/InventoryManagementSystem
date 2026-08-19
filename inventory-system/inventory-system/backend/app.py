"""
Inventory Management System - Backend API
Flask + SQLite REST API. Also serves the static frontend so the whole
app can be run with a single command.
"""

import os
import sqlite3
from datetime import datetime, timezone

from flask import Flask, g, jsonify, request, send_from_directory

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
FRONTEND_DIR = os.path.join(os.path.dirname(BASE_DIR), "frontend")
DB_PATH = os.path.join(BASE_DIR, "inventory.db")

app = Flask(__name__, static_folder=FRONTEND_DIR, static_url_path="")


# --------------------------------------------------------------------------
# Database helpers
# --------------------------------------------------------------------------

def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


@app.teardown_appcontext
def close_db(exception=None):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_db():
    db = sqlite3.connect(DB_PATH)
    db.row_factory = sqlite3.Row
    db.executescript(
        """
        CREATE TABLE IF NOT EXISTS products (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            sku TEXT UNIQUE NOT NULL,
            name TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'Uncategorized',
            quantity INTEGER NOT NULL DEFAULT 0,
            reorder_level INTEGER NOT NULL DEFAULT 5,
            unit_price REAL NOT NULL DEFAULT 0,
            supplier TEXT DEFAULT '',
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS stock_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            product_id INTEGER NOT NULL,
            change INTEGER NOT NULL,
            reason TEXT DEFAULT '',
            balance_after INTEGER NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
        );
        """
    )
    db.commit()

    # Seed with sample data on first run only.
    count = db.execute("SELECT COUNT(*) AS c FROM products").fetchone()["c"]
    if count == 0:
        now = datetime.now(timezone.utc).isoformat()
        sample = [
            ("SKU-1001", "Wireless Mouse", "Electronics", 42, 10, 14.99, "Logitech Supply Co."),
            ("SKU-1002", "USB-C Cable 1m", "Electronics", 8, 15, 6.50, "Anker Direct"),
            ("SKU-1003", "Mechanical Keyboard", "Electronics", 17, 5, 59.99, "Logitech Supply Co."),
            ("SKU-2001", "A4 Paper Ream", "Office Supplies", 120, 30, 4.25, "OfficeMax Wholesale"),
            ("SKU-2002", "Stapler", "Office Supplies", 3, 10, 3.99, "OfficeMax Wholesale"),
            ("SKU-3001", "Shipping Box (Medium)", "Warehouse", 250, 50, 0.85, "PackRight Ltd."),
            ("SKU-3002", "Packing Tape Roll", "Warehouse", 6, 20, 2.10, "PackRight Ltd."),
        ]
        db.executemany(
            """INSERT INTO products (sku, name, category, quantity, reorder_level, unit_price, supplier, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            [(*row, now) for row in sample],
        )
        db.commit()
    db.close()


# --------------------------------------------------------------------------
# Serialization
# --------------------------------------------------------------------------

def serialize_product(row):
    return {
        "id": row["id"],
        "sku": row["sku"],
        "name": row["name"],
        "category": row["category"],
        "quantity": row["quantity"],
        "reorder_level": row["reorder_level"],
        "unit_price": row["unit_price"],
        "supplier": row["supplier"],
        "updated_at": row["updated_at"],
        "low_stock": row["quantity"] <= row["reorder_level"],
        "stock_value": round(row["quantity"] * row["unit_price"], 2),
    }


def serialize_log(row):
    return {
        "id": row["id"],
        "product_id": row["product_id"],
        "product_name": row["name"] if "name" in row.keys() else None,
        "change": row["change"],
        "reason": row["reason"],
        "balance_after": row["balance_after"],
        "created_at": row["created_at"],
    }


def now_iso():
    return datetime.now(timezone.utc).isoformat()


# --------------------------------------------------------------------------
# Static frontend
# --------------------------------------------------------------------------

@app.route("/")
def index():
    return send_from_directory(FRONTEND_DIR, "index.html")


# --------------------------------------------------------------------------
# API: products
# --------------------------------------------------------------------------

@app.route("/api/products", methods=["GET"])
def list_products():
    db = get_db()
    search = request.args.get("search", "").strip()
    category = request.args.get("category", "").strip()
    low_stock_only = request.args.get("low_stock") == "true"

    query = "SELECT * FROM products WHERE 1=1"
    params = []

    if search:
        query += " AND (name LIKE ? OR sku LIKE ?)"
        like = f"%{search}%"
        params.extend([like, like])

    if category:
        query += " AND category = ?"
        params.append(category)

    query += " ORDER BY name ASC"

    rows = db.execute(query, params).fetchall()
    products = [serialize_product(r) for r in rows]

    if low_stock_only:
        products = [p for p in products if p["low_stock"]]

    return jsonify(products)


@app.route("/api/products/<int:product_id>", methods=["GET"])
def get_product(product_id):
    db = get_db()
    row = db.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
    if row is None:
        return jsonify({"error": "Product not found"}), 404
    return jsonify(serialize_product(row))


@app.route("/api/products", methods=["POST"])
def create_product():
    data = request.get_json(force=True, silent=True) or {}

    sku = (data.get("sku") or "").strip()
    name = (data.get("name") or "").strip()
    if not sku or not name:
        return jsonify({"error": "sku and name are required"}), 400

    try:
        quantity = int(data.get("quantity", 0))
        reorder_level = int(data.get("reorder_level", 5))
        unit_price = float(data.get("unit_price", 0))
    except (TypeError, ValueError):
        return jsonify({"error": "quantity, reorder_level and unit_price must be numeric"}), 400

    category = (data.get("category") or "Uncategorized").strip()
    supplier = (data.get("supplier") or "").strip()

    db = get_db()
    try:
        cur = db.execute(
            """INSERT INTO products (sku, name, category, quantity, reorder_level, unit_price, supplier, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (sku, name, category, quantity, reorder_level, unit_price, supplier, now_iso()),
        )
        db.commit()
    except sqlite3.IntegrityError:
        return jsonify({"error": f"SKU '{sku}' already exists"}), 409

    if quantity:
        db.execute(
            """INSERT INTO stock_log (product_id, change, reason, balance_after, created_at)
               VALUES (?, ?, ?, ?, ?)""",
            (cur.lastrowid, quantity, "Initial stock", quantity, now_iso()),
        )
        db.commit()

    row = db.execute("SELECT * FROM products WHERE id = ?", (cur.lastrowid,)).fetchone()
    return jsonify(serialize_product(row)), 201


@app.route("/api/products/<int:product_id>", methods=["PUT"])
def update_product(product_id):
    db = get_db()
    row = db.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
    if row is None:
        return jsonify({"error": "Product not found"}), 404

    data = request.get_json(force=True, silent=True) or {}

    sku = (data.get("sku") or row["sku"]).strip()
    name = (data.get("name") or row["name"]).strip()
    category = (data.get("category") or row["category"]).strip()
    supplier = data.get("supplier", row["supplier"])

    try:
        reorder_level = int(data.get("reorder_level", row["reorder_level"]))
        unit_price = float(data.get("unit_price", row["unit_price"]))
    except (TypeError, ValueError):
        return jsonify({"error": "reorder_level and unit_price must be numeric"}), 400

    try:
        db.execute(
            """UPDATE products
               SET sku = ?, name = ?, category = ?, reorder_level = ?, unit_price = ?, supplier = ?, updated_at = ?
               WHERE id = ?""",
            (sku, name, category, reorder_level, unit_price, supplier, now_iso(), product_id),
        )
        db.commit()
    except sqlite3.IntegrityError:
        return jsonify({"error": f"SKU '{sku}' already exists"}), 409

    row = db.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
    return jsonify(serialize_product(row))


@app.route("/api/products/<int:product_id>", methods=["DELETE"])
def delete_product(product_id):
    db = get_db()
    row = db.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
    if row is None:
        return jsonify({"error": "Product not found"}), 404
    db.execute("DELETE FROM products WHERE id = ?", (product_id,))
    db.commit()
    return jsonify({"message": "Product deleted"})


@app.route("/api/products/<int:product_id>/adjust", methods=["POST"])
def adjust_stock(product_id):
    """Increase or decrease stock and record the movement in stock_log."""
    db = get_db()
    row = db.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
    if row is None:
        return jsonify({"error": "Product not found"}), 404

    data = request.get_json(force=True, silent=True) or {}
    try:
        change = int(data.get("change"))
    except (TypeError, ValueError):
        return jsonify({"error": "change must be an integer (e.g. 5 or -3)"}), 400

    reason = (data.get("reason") or ("Stock in" if change > 0 else "Stock out")).strip()

    new_quantity = row["quantity"] + change
    if new_quantity < 0:
        return jsonify({"error": "Adjustment would result in negative stock"}), 400

    db.execute(
        "UPDATE products SET quantity = ?, updated_at = ? WHERE id = ?",
        (new_quantity, now_iso(), product_id),
    )
    db.execute(
        """INSERT INTO stock_log (product_id, change, reason, balance_after, created_at)
           VALUES (?, ?, ?, ?, ?)""",
        (product_id, change, reason, new_quantity, now_iso()),
    )
    db.commit()

    row = db.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
    return jsonify(serialize_product(row))


@app.route("/api/categories", methods=["GET"])
def list_categories():
    db = get_db()
    rows = db.execute("SELECT DISTINCT category FROM products ORDER BY category ASC").fetchall()
    return jsonify([r["category"] for r in rows])


@app.route("/api/logs", methods=["GET"])
def list_logs():
    db = get_db()
    limit = request.args.get("limit", 50, type=int)
    rows = db.execute(
        """SELECT stock_log.*, products.name AS name
           FROM stock_log
           JOIN products ON products.id = stock_log.product_id
           ORDER BY stock_log.created_at DESC
           LIMIT ?""",
        (limit,),
    ).fetchall()
    return jsonify([serialize_log(r) for r in rows])


@app.route("/api/stats", methods=["GET"])
def stats():
    db = get_db()
    rows = db.execute("SELECT * FROM products").fetchall()
    products = [serialize_product(r) for r in rows]

    total_items = sum(p["quantity"] for p in products)
    total_value = round(sum(p["stock_value"] for p in products), 2)
    low_stock = [p for p in products if p["low_stock"]]
    categories = sorted({p["category"] for p in products})

    return jsonify(
        {
            "total_skus": len(products),
            "total_items": total_items,
            "total_value": total_value,
            "low_stock_count": len(low_stock),
            "low_stock_items": low_stock,
            "category_count": len(categories),
        }
    )


if __name__ == "__main__":
    init_db()
    print(f"Database ready at {DB_PATH}")
    print("Starting server at http://127.0.0.1:5000")
    app.run(debug=True, port=5000, use_reloader=False)
