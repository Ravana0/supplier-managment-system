const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const path = require('path');

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/supplier_management';

// ---------- models ----------
// toJSON: expose `id` (string) instead of `_id`/`__v` so the frontend stays simple.
const toJSON = {
  virtuals: false,
  transform: (_doc, ret) => { ret.id = String(ret._id); delete ret._id; delete ret.__v; return ret; },
};
const opts = { timestamps: { createdAt: 'created_at', updatedAt: false }, toJSON };

const User = mongoose.model('User', new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password_hash: { type: String, required: true },
}, opts));

const Supplier = mongoose.model('Supplier', new mongoose.Schema({
  user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: true, trim: true },
  contact_person: { type: String, default: '' },
  email: { type: String, default: '' },
  phone: { type: String, default: '' },
  address: { type: String, default: '' },
  status: { type: String, enum: ['active', 'inactive'], default: 'active' },
}, opts));

const Product = mongoose.model('Product', new mongoose.Schema({
  supplier_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', required: true, index: true },
  name: { type: String, required: true, trim: true },
  sku: { type: String, default: '' },
  price: { type: Number, required: true, min: 0, default: 0 },
  stock: { type: Number, required: true, min: 0, default: 0 },
  description: { type: String, default: '' },
}, opts));

// ---------- app ----------
const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const sign = (u) => jwt.sign({ id: String(u._id || u.id), email: u.email }, JWT_SECRET, { expiresIn: '7d' });
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const validId = (id) => mongoose.isValidObjectId(id);

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Missing token' });
  try { req.user = jwt.verify(token, JWT_SECRET); next(); }
  catch { res.status(401).json({ error: 'Invalid or expired token' }); }
}

const ownSupplier = (id, userId) =>
  validId(id) ? Supplier.findOne({ _id: id, user_id: userId }) : null;

async function ownProduct(id, userId) {
  if (!validId(id)) return null;
  const p = await Product.findById(id);
  if (!p) return null;
  return (await Supplier.exists({ _id: p.supplier_id, user_id: userId })) ? p : null;
}

// ---------- auth ----------
app.post('/api/auth/register', wrap(async (req, res) => {
  const name = str(req.body.name), email = str(req.body.email).toLowerCase(), password = req.body.password || '';
  if (!name || !/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Enter a name and a valid email' });
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  if (await User.exists({ email })) return res.status(409).json({ error: 'An account with this email already exists' });
  const u = await User.create({ name, email, password_hash: await bcrypt.hash(password, 10) });
  res.status(201).json({ token: sign(u), user: { id: String(u._id), name: u.name, email: u.email } });
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  const email = str(req.body.email).toLowerCase(), password = req.body.password || '';
  const u = await User.findOne({ email });
  if (!u || !(await bcrypt.compare(password, u.password_hash)))
    return res.status(401).json({ error: 'Email or password is incorrect' });
  res.json({ token: sign(u), user: { id: String(u._id), name: u.name, email: u.email } });
}));

app.get('/api/auth/me', auth, wrap(async (req, res) => {
  const u = validId(req.user.id) ? await User.findById(req.user.id) : null;
  if (!u) return res.status(401).json({ error: 'User no longer exists' });
  res.json({ id: String(u._id), name: u.name, email: u.email });
}));

// ---------- suppliers ----------
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

app.get('/api/suppliers', auth, wrap(async (req, res) => {
  const q = str(req.query.q);
  const filter = { user_id: req.user.id };
  if (q) {
    const re = new RegExp(escapeRe(q), 'i');
    filter.$or = [{ name: re }, { contact_person: re }, { email: re }];
  }
  const suppliers = await Supplier.find(filter).collation({ locale: 'en' }).sort({ name: 1 });
  const counts = await Product.aggregate([
    { $match: { supplier_id: { $in: suppliers.map((s) => s._id) } } },
    { $group: { _id: '$supplier_id', n: { $sum: 1 } } },
  ]);
  const map = new Map(counts.map((c) => [String(c._id), c.n]));
  res.json(suppliers.map((s) => ({ ...s.toJSON(), product_count: map.get(String(s._id)) || 0 })));
}));

function supplierInput(b) {
  const name = str(b.name);
  if (!name) return { error: 'Supplier name is required' };
  const email = str(b.email);
  if (email && !/^\S+@\S+\.\S+$/.test(email)) return { error: 'Enter a valid supplier email' };
  return { value: { name, contact_person: str(b.contact_person), email, phone: str(b.phone),
    address: str(b.address), status: b.status === 'inactive' ? 'inactive' : 'active' } };
}

app.post('/api/suppliers', auth, wrap(async (req, res) => {
  const { error, value } = supplierInput(req.body);
  if (error) return res.status(400).json({ error });
  res.status(201).json(await Supplier.create({ ...value, user_id: req.user.id }));
}));

app.get('/api/suppliers/:id', auth, wrap(async (req, res) => {
  const s = await ownSupplier(req.params.id, req.user.id);
  if (!s) return res.status(404).json({ error: 'Supplier not found' });
  res.json(s);
}));

app.put('/api/suppliers/:id', auth, wrap(async (req, res) => {
  const s = await ownSupplier(req.params.id, req.user.id);
  if (!s) return res.status(404).json({ error: 'Supplier not found' });
  const { error, value } = supplierInput(req.body);
  if (error) return res.status(400).json({ error });
  s.set(value);
  res.json(await s.save());
}));

app.delete('/api/suppliers/:id', auth, wrap(async (req, res) => {
  const s = await ownSupplier(req.params.id, req.user.id);
  if (!s) return res.status(404).json({ error: 'Supplier not found' });
  await Product.deleteMany({ supplier_id: s._id });
  await s.deleteOne();
  res.status(204).end();
}));

// ---------- products ----------
function productInput(b) {
  const name = str(b.name);
  const price = Number(b.price), stock = Number(b.stock ?? 0);
  if (!name) return { error: 'Product name is required' };
  if (!Number.isFinite(price) || price < 0) return { error: 'Price must be 0 or more' };
  if (!Number.isInteger(stock) || stock < 0) return { error: 'Stock must be a whole number, 0 or more' };
  return { value: { name, sku: str(b.sku), price, stock, description: str(b.description) } };
}

app.get('/api/suppliers/:id/products', auth, wrap(async (req, res) => {
  const s = await ownSupplier(req.params.id, req.user.id);
  if (!s) return res.status(404).json({ error: 'Supplier not found' });
  res.json(await Product.find({ supplier_id: s._id }).collation({ locale: 'en' }).sort({ name: 1 }));
}));

app.post('/api/suppliers/:id/products', auth, wrap(async (req, res) => {
  const s = await ownSupplier(req.params.id, req.user.id);
  if (!s) return res.status(404).json({ error: 'Supplier not found' });
  const { error, value } = productInput(req.body);
  if (error) return res.status(400).json({ error });
  res.status(201).json(await Product.create({ ...value, supplier_id: s._id }));
}));

app.put('/api/products/:id', auth, wrap(async (req, res) => {
  const p = await ownProduct(req.params.id, req.user.id);
  if (!p) return res.status(404).json({ error: 'Product not found' });
  const { error, value } = productInput(req.body);
  if (error) return res.status(400).json({ error });
  p.set(value);
  res.json(await p.save());
}));

app.delete('/api/products/:id', auth, wrap(async (req, res) => {
  const p = await ownProduct(req.params.id, req.user.id);
  if (!p) return res.status(404).json({ error: 'Product not found' });
  await p.deleteOne();
  res.status(204).end();
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  console.error(err);
  res.status(500).json({ error: 'Server error. Try again.' });
});

mongoose.connect(MONGODB_URI)
  .then(() => {
    console.log('MongoDB connected');
    app.listen(PORT, () => console.log(`Supplier Management running on http://localhost:${PORT}`));
  })
  .catch((e) => { console.error('MongoDB connection failed:', e.message); process.exit(1); });
