
import express from 'express';
import MandiPrice from '../models/MandiPrice.js';
import authMiddleware from '../middleware/authMiddleware.js';

const router = express.Router();

const RESOURCE_ID = '9ef84268-d588-465a-a308-a864a43d0070';

// Convert DD/MM/YYYY into a valid Date.
const parseMarketDate = (value) => {
  if (!value) return null;

  const match = String(value).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);

  if (match) {
    const [, day, month, year] = match;
    return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return null;

  return new Date(Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate()
  ));
};

// Recalculate trends using the previous recorded date.
export const recalculateAllTrends = async () => {
  const records = await MandiPrice.find({})
    .sort({
      crop: 1,
      market: 1,
      state: 1,
      variety: 1,
      priceDate: 1
    })
    .lean();

  const groups = new Map();

  for (const record of records) {
    const groupKey = [
      record.crop,
      record.market,
      record.state,
      record.variety
    ].join('|');

    if (!groups.has(groupKey)) {
      groups.set(groupKey, new Map());
    }

    const dateKey = new Date(record.priceDate)
      .toISOString()
      .slice(0, 10);

    const dates = groups.get(groupKey);

    if (!dates.has(dateKey)) {
      dates.set(dateKey, []);
    }

    dates.get(dateKey).push(record);
  }

  const operations = [];

  for (const dates of groups.values()) {
    const sortedDates = [...dates.keys()].sort();

    let previousAverage = null;

    for (const dateKey of sortedDates) {
      const dayRecords = dates.get(dateKey);

      const average =
        dayRecords.reduce(
          (sum, record) => sum + Number(record.modalPrice || 0),
          0
        ) / dayRecords.length;

      let trend = 'no-history';

      if (previousAverage !== null) {
        if (average > previousAverage) {
          trend = 'up';
        } else if (average < previousAverage) {
          trend = 'down';
        } else {
          trend = 'stable';
        }
      }

      for (const record of dayRecords) {
        operations.push({
          updateOne: {
            filter: { _id: record._id },
            update: { $set: { trend } }
          }
        });
      }

      previousAverage = average;
    }
  }

  for (let i = 0; i < operations.length; i += 1000) {
    await MandiPrice.bulkWrite(operations.slice(i, i + 1000));
  }

  return operations.length;
};

// Convert government records into database operations.
const buildOperations = (records) => {
  return records
    .map((record) => {
      const priceDate = parseMarketDate(record.arrival_date);

      const minPrice = Number(record.min_price);
      const maxPrice = Number(record.max_price);
      const modalPrice = Number(record.modal_price);

      if (
        !priceDate ||
        !record.commodity ||
        !record.market ||
        !record.state ||
        !Number.isFinite(minPrice) ||
        !Number.isFinite(maxPrice) ||
        !Number.isFinite(modalPrice)
      ) {
        return null;
      }

      const crop = String(record.commodity).trim();
      const market = String(record.market).trim();
      const state = String(record.state).trim();
      const variety = String(record.variety || 'Common').trim();

      return {
        updateOne: {
          filter: {
            crop,
            market,
            state,
            variety,
            priceDate
          },
          update: {
            $set: {
              crop,
              market,
              state,
              variety,
              minPrice,
              maxPrice,
              modalPrice,
              unit: '₹/Quintal',
              priceDate
            },
            $setOnInsert: {
              trend: 'no-history'
            }
          },
          upsert: true
        }
      };
    })
    .filter(Boolean);
};

// Save records in batches and recalculate trends.
const saveMandiRecords = async (records) => {
  let savedCount = 0;

  const operations = buildOperations(records);

  for (let i = 0; i < operations.length; i += 1000) {
    const batch = operations.slice(i, i + 1000);
    const result = await MandiPrice.bulkWrite(batch, {
      ordered: false
    });

    savedCount +=
      (result.upsertedCount || 0) +
      (result.modifiedCount || 0);
  }

  await recalculateAllTrends();

  return savedCount;
};

// GET all mandi prices.
router.get('/', authMiddleware, async (req, res) => {
  try {
    const prices = await MandiPrice.find({})
      .sort({ priceDate: -1, crop: 1 })
      .lean();

    res.json(prices);
  } catch (error) {
    console.error('Get mandi prices error:', error);
    res.status(500).json({
      message: 'Failed to fetch mandi prices.'
    });
  }
});

// GET available crops.
router.get('/crops', authMiddleware, async (req, res) => {
  try {
    const crops = await MandiPrice.distinct('crop');
    res.json(crops.sort());
  } catch (error) {
    res.status(500).json({
      message: 'Failed to fetch crops.'
    });
  }
});

// GET available states.
router.get('/states', authMiddleware, async (req, res) => {
  try {
    const states = await MandiPrice.distinct('state');
    res.json(states.sort());
  } catch (error) {
    res.status(500).json({
      message: 'Failed to fetch states.'
    });
  }
});

// MANUAL PRICE ENTRY.
router.post('/', authMiddleware, async (req, res) => {
  try {
    const {
      crop,
      market,
      state,
      variety,
      minPrice,
      maxPrice,
      modalPrice,
      priceDate
    } = req.body;

    if (
      !crop ||
      !market ||
      !state ||
      minPrice === undefined ||
      maxPrice === undefined ||
      modalPrice === undefined ||
      !priceDate
    ) {
      return res.status(400).json({
        message: 'Please provide all required mandi price fields.'
      });
    }

    const parsedDate = parseMarketDate(priceDate);

    if (!parsedDate) {
      return res.status(400).json({
        message: 'Invalid price date.'
      });
    }

    const price = await MandiPrice.findOneAndUpdate(
      {
        crop: crop.trim(),
        market: market.trim(),
        state: state.trim(),
        variety: (variety || 'Common').trim(),
        priceDate: parsedDate
      },
      {
        $set: {
          crop: crop.trim(),
          market: market.trim(),
          state: state.trim(),
          variety: (variety || 'Common').trim(),
          minPrice: Number(minPrice),
          maxPrice: Number(maxPrice),
          modalPrice: Number(modalPrice),
          unit: '₹/Quintal',
          priceDate: parsedDate
        }
      },
      {
        new: true,
        upsert: true,
        runValidators: true
      }
    );

    await recalculateAllTrends();

    res.status(201).json({
      message: 'Mandi price saved successfully.',
      price
    });
  } catch (error) {
    console.error('Save mandi price error:', error);
    res.status(500).json({
      message: 'Failed to save mandi price.'
    });
  }
});

// DELETE a mandi price.
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const deleted = await MandiPrice.findByIdAndDelete(req.params.id);

    if (!deleted) {
      return res.status(404).json({
        message: 'Mandi price not found.'
      });
    }

    await recalculateAllTrends();

    res.json({
      message: 'Mandi price deleted successfully.'
    });
  } catch (error) {
    console.error('Delete mandi price error:', error);
    res.status(500).json({
      message: 'Failed to delete mandi price.'
    });
  }
});

// Sync directly from data.gov.in.
router.post('/sync', authMiddleware, async (req, res) => {
  try {
    const apiKey = process.env.DATA_GOV_API_KEY;

    if (!apiKey) {
      return res.status(500).json({
        message: 'Government API key is not configured.'
      });
    }

    const url = new URL(
      `https://api.data.gov.in/resource/${RESOURCE_ID}`
    );

    url.searchParams.set('api-key', apiKey);
    url.searchParams.set('format', 'json');
    url.searchParams.set('limit', '1000');

    const response = await fetch(url);

    if (!response.ok) {
      throw new Error(`Government API returned ${response.status}`);
    }

    const data = await response.json();
    const records = data.records || [];

    const savedCount = await saveMandiRecords(records);

    res.json({
      message: 'Government mandi prices synced successfully.',
      fetched: records.length,
      saved: savedCount
    });
  } catch (error) {
    console.error('Mandi sync error:', error);
    res.status(500).json({
      message: 'Failed to sync government mandi prices.'
    });
  }
});

// Receive official records from the local Python sync script.
router.post('/sync-from-github', async (req, res) => {
  try {
    const secret = req.headers['x-sync-secret'];

    if (
      !process.env.MANDI_SYNC_SECRET ||
      secret !== process.env.MANDI_SYNC_SECRET
    ) {
      return res.status(401).json({
        message: 'Unauthorized sync request.'
      });
    }

    const { records } = req.body;

    if (!Array.isArray(records)) {
      return res.status(400).json({
        message: 'Records must be an array.'
      });
    }

    const savedCount = await saveMandiRecords(records);

    res.json({
      message: 'Mandi records uploaded successfully.',
      received: records.length,
      saved: savedCount
    });
  } catch (error) {
    console.error('Mandi upload error:', error);
    res.status(500).json({
      message: 'Failed to upload mandi records.'
    });
  }
});

export default router;
