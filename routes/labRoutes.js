const express = require('express');
const router = express.Router();
const Experiment = require('../models/Experiment'); // Your database model
const { evaluateLab } = require('../services/geminiEvaluator'); // Import the AI Service
const Student = require('../models/student');
const auth = require('../middleware/auth');
const jwt = require('jsonwebtoken');

// Helper middleware to check for user tokens on GET requests without blocking guests
const optionalAuth = async (req, res, next) => {
    const authorizationToken = req.header('Authorization')?.replace(/^Bearer\s+/i, '');
    const token = req.header('x-auth-token') || authorizationToken;

    if (token) {
        try {
            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            const studentId = decoded.student?.id || decoded.id || decoded.studentId;

            req.student = studentId
                ? await Student.findById(studentId)
                : null;
        } catch (err) {
            req.student = null;
        }
    }

    next();
};
// GET Route to fetch all experiments for the labs.html dashboard
router.get('/catalog', async (req, res) => {
    try {
        // Fetch all experiments from the database
        const labs = await Experiment.find({});
        res.status(200).json(labs);
    } catch (error) {
        console.error("Database Error:", error);
        res.status(500).json({ message: "Failed to load laboratory catalog" });
    }
});

// GET Route to fetch a single experiment by its experimentCode (e.g., M2:01)
router.get('/:code', optionalAuth, async (req, res) => {
    try {
        const lab = await Experiment.findOne({ experimentCode: req.params.code });
        if (!lab) {
            return res.status(404).json({ message: "Experiment blueprint not found in database." });
        }

        // Check if the lab is PRO-gated and if the visiting student has PRO access
        if (lab.isPremium && (!req.student || !req.student.isPremium)) {
            return res.status(403).json({
                message: "This advanced laboratory simulation requires a MohAcademy PRO subscription.",
                requiresUpgrade: true
            });
        }

        res.status(200).json(lab);
    } catch (error) {
        console.error("Database Error:", error);
        res.status(500).json({ message: "Failed to retrieve the laboratory parameters." });
    }
});

// POST Route to receive student data and trigger grading
router.post('/:code/submit', auth, async (req, res) => {
    try {
        // 1. Fetch the rules for this specific experiment
        const lab = await Experiment.findOne({ experimentCode: req.params.code });
        if (!lab) {
            return res.status(404).json({ message: "Experiment blueprint not found." });
        }

        // --- AI GRADING: PRO ONLY ---
        const studentId =
            req.user?.id ||
            req.user?._id ||
            req.student?.id ||
            req.student?._id;

        const student = studentId
            ? await Student.findById(studentId)
            : null;

        if (!student) {
            return res.status(401).json({
                code: "STUDENT_SESSION_INVALID",
                message: "Your session could not be verified. Please sign in again."
            });
        }

        if (!student.isPremium) {
            return res.status(403).json({
                code: "AI_GRADING_PRO_ONLY",
                message: "AI Lab Grading is exclusively available to MohAcademy PRO students. You can still use the virtual laboratory, but AI examiner evaluation requires PRO.",
                requiresUpgrade: true
            });
        }
        // -----------------------------

        // 2. Send student payload and the rules to Gemini
        const evaluationResult = await evaluateLab(req.body, lab);

        // --- GAMIFICATION INJECTION ---
        if (student) {
            student.xpScore = (student.xpScore || 0) + 50;
            student.tasksResolved = (student.tasksResolved || 0) + 1;

            if (!student.unlockedBadges.includes('Lab Explorer')) {
                student.unlockedBadges.push('Lab Explorer');
            }
            await student.save();
        }
        // ------------------------------

        // 3. Send the grade back to the browser
        res.status(200).json(evaluationResult);

    } catch (error) {
        const status = Number(error.status || error.response?.status);

        console.error("[Lab Grading Submission Error]", {
            experiment: req.params.code,
            message: error.message,
            status,
            stack: error.stack
        });

        const temporaryFailure = [429, 500, 502, 503, 504].includes(status);

        return res.status(temporaryFailure ? 503 : 500).json({
            code: temporaryFailure
                ? "AI_GRADING_TEMPORARILY_UNAVAILABLE"
                : "AI_GRADING_FAILED",
            message: temporaryFailure
                ? "The AI examiner is temporarily unavailable. Your practical submission has not been graded. Please try again shortly."
                : "The AI examiner could not process this submission. Please try again.",
            retryable: temporaryFailure
        });
    }
});

module.exports = router;