
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import mongoose from 'mongoose';

import authRoutes from './routes/authRoutes.js';
import cropRoutes from './routes/cropRoutes.js';
import advisoryRoutes from './routes/advisoryRoutes.js';
import mandiRoutes, { recalculateAllTrends } from './routes/mandiRoutes.js';
import schemeRoutes from './routes/schemeRoutes.js';
import expertRoutes from './routes/expertRoutes.js';
import aiRoutes from './routes/aiRoutes.js';

dotenv.config();

const app = express();

app.use((req, res, next) => {
  console.log(`${req.method} ${req.originalUrl} from ${req.headers.origin || 'no-origin'}`);
  next();
});

const allowedOrigins = [
  'http://localhost:5173',
  'https://kisan-setu-smart-agriculture-platform-1.onrender.com'
];

app.use(cors({
  origin: allowedOrigins,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  credentials: true
}));

app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    message: 'Kisan Setu API is running'
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/crops', cropRoutes);
app.use('/api/advisory', advisoryRoutes);
app.use('/api/mandi', mandiRoutes);
app.use('/api/schemes', schemeRoutes);
app.use('/api/expert', expertRoutes);
app.use('/api/ai', aiRoutes);

const PORT = process.env.PORT || 5001;

mongoose
  .connect(process.env.MONGO_URI)
  .then(() => {
    console.log('MongoDB connected successfully');

    app.listen(PORT, () => {
      console.log(`Kisan Setu server running on port ${PORT}`);

      recalculateAllTrends()
        .then((count) => {
          console.log(`Recalculated trends for ${count} mandi records`);
        })
        .catch((error) => {
          console.error('Mandi trend recalculation failed:', error);
        });
    });
  })
  .catch((error) => {
    console.error('MongoDB connection failed:', error.message);
  });
