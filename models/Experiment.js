
const mongoose = require('mongoose');

const ExperimentSchema = new mongoose.Schema({
    experimentCode: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    subject: { type: String, required: true },
    category: { type: String, required: true },
    description: { type: String },

    xpReward: { type: Number, default: 50 },
    instructions: [{ type: String }],
    isPremium: { type: Boolean, required: true, default: false },

    // Virtual experiment configuration
    simulationSettings: {
        type: mongoose.Schema.Types.Mixed,
        default: {}
    },

    // Experiment-specific practical layout and content
    tableStructure: {
        type: mongoose.Schema.Types.Mixed,
        default: []
    },
    calculationsBlock: {
        type: mongoose.Schema.Types.Mixed,
        default: null
    },
    manualContent: {
        type: String,
        default: ""
    },

    // Grading configuration
    gradingRubric: {
        type: mongoose.Schema.Types.Mixed,
        default: {}
    },
    aiGradingRubric: {
        type: String,
        default: ""
    },
    maxMarks: {
        type: Number,
        min: 1,
        default: null
    },
    experimentType: {
        type: String,
        default: "mainstream"
    }
}, { timestamps: true });

module.exports = mongoose.model('Experiment', ExperimentSchema);
