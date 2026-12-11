const express = require('express');
const router = express.Router();
const uploadPdf = require('../config/pdfUploader');
const paperController = require('../controllers/paperController');
const optionalAuth = require('../middleware/optionalAuth');

// POST route to upload a paper
router.post('/upload', uploadPdf.array('pdfFiles', 10), paperController.uploadPaper);

// GET route to fetch papers using the student's current database status
router.get('/', optionalAuth, paperController.getAllPapers);

module.exports = router;