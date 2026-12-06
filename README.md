# Supplier Management System

Node.js + Express + **MongoDB (Mongoose)** backend with JWT auth, and a single-page frontend served from `/public`.

## Run
1. Start MongoDB locally, or create a free MongoDB Atlas cluster and copy its connection string.
2. Install and start:
```bash
npm install
MONGODB_URI="mongodb://127.0.0.1:27017/supplier_management" JWT_SECRET="a-long-random-string" npm start
```
Windows PowerShell: `$env:MONGODB_URI="..."; $env:JWT_SECRET="..."; npm start`

Open http://localhost:3000, create an account, and add suppliers and products.

## Collections
`users`, `suppliers`, `products` (created automatically).

## API (all `/api/suppliers*` and `/api/products*` need `Authorization: Bearer <token>`)
| Method | Path | Purpose |
|---|---|---|
| POST | /api/auth/register | `{name,email,password}` -> `{token,user}` |
| POST | /api/auth/login | `{email,password}` -> `{token,user}` |
| GET | /api/auth/me | Current user |
| GET/POST | /api/suppliers | List (`?q=` search) / create |
| GET/PUT/DELETE | /api/suppliers/:id | Read / update / delete (also deletes its products) |
| GET/POST | /api/suppliers/:id/products | List / add products |
| PUT/DELETE | /api/products/:id | Update / delete a product |

SCREEN SHOTS 
"https://github.com/user-attachments/assets/0635ba24-45c0-4ad6-b5f1-3e07dafa1da4" />
