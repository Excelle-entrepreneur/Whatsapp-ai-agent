'use strict';

const express = require('express');
const MessageLog = require('../models/MessageLog');
const { asyncHandler } = require('./middleware');

const router = express.Router();

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const conversations = await MessageLog.aggregate([
      { $sort: { createdAt: -1 } },
      {
        $group: {
          _id: '$phone',
          lastMessage: { $first: '$content' },
          lastDirection: { $first: '$direction' },
          lastAt: { $first: '$createdAt' },
          contactName: { $max: '$contactName' },
          messageCount: { $sum: 1 },
        },
      },
      { $sort: { lastAt: -1 } },
      { $limit: 100 },
      {
        $project: {
          _id: 0,
          phone: '$_id',
          contactName: 1,
          lastMessage: 1,
          lastDirection: 1,
          lastAt: 1,
          messageCount: 1,
        },
      },
    ]);
    res.json(conversations);
  })
);

router.get(
  '/:phone',
  asyncHandler(async (req, res) => {
    const phone = String(req.params.phone).replace(/[^\d]/g, '');
    const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 200));
    const messages = await MessageLog.find({ phone }).sort({ createdAt: -1 }).limit(limit).lean();
    res.json({ phone, messages: messages.reverse() });
  })
);

module.exports = router;
