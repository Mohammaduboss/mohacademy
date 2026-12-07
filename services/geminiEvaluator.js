
const { GoogleGenerativeAI } = require('@google/generative-ai');
function parseGeminiEvaluation(responseText) {
    let text = String(responseText || '')
        .replace(/```json/gi, '')
        .replace(/```/g, '')
        .trim();

    // Extract the JSON object if Gemini adds surrounding text.
    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');

    if (firstBrace === -1 || lastBrace === -1 || lastBrace < firstBrace) {
        throw new Error('Gemini did not return a valid JSON object.');
    }

    text = text.slice(firstBrace, lastBrace + 1);

    try {
        return JSON.parse(text);
    } catch (firstError) {
        // Correct invalid backslashes, commonly produced by LaTeX
        // inside JSON feedback strings.
        const repairedText = text
            .replace(/\\(?!["\\/bfnrtu])/g, '\\\\')
            .replace(/\\u(?![0-9a-fA-F]{4})/g, '\\\\u');

        try {
            return JSON.parse(repairedText);
        } catch (secondError) {
            console.error('Gemini JSON parsing failed:', secondError.message);
            throw new Error('The examiner returned an unreadable evaluation. Please retry.');
        }
    }
}
async function generateEvaluationWithRetry(model, prompt, retries = 3) {
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            return await model.generateContent(prompt);
        } catch (error) {
            const status = error.status || error.response?.status;

            if (![429, 500, 502, 503, 504].includes(status) || attempt === retries) {
                throw error;
            }

            const delay = 1500 * Math.pow(2, attempt);

            console.warn(
                `[AI Examiner] Gemini returned ${status}. Retrying in ${delay}ms.`
            );

            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }
}

function promptValue(value, fallback = 'Not provided') {
    if (value === undefined || value === null || value === '') {
        return fallback;
    }

    if (typeof value === 'string') return value;

    try {
        return JSON.stringify(value, null, 2);
    } catch (error) {
        return String(value);
    }
}

function getExperimentMaxMarks(labBlueprint, isStation) {
    // Practical stations retain their existing 10-mark allocation.
    // All standard virtual practical experiments are marked out of 40.
    return isStation ? 10 : 40;
}

function buildExperimentContext(labBlueprint, experimentRubric, maxMarks) {
    return `
EXPERIMENT BLUEPRINT:

Experiment code: ${labBlueprint.experimentCode || 'Not provided'}
Subject: ${labBlueprint.subject || 'Not provided'}
Title: ${labBlueprint.title || 'Untitled experiment'}
Category: ${labBlueprint.category || 'Not provided'}
Maximum marks: ${maxMarks}

EXPERIMENT INSTRUCTIONS:
${promptValue(labBlueprint.instructions)}

EXPECTED TABLE STRUCTURE:
${promptValue(labBlueprint.tableStructure)}

CALCULATIONS REQUIRED:
${promptValue(labBlueprint.calculationsBlock)}

EXPERIMENT MANUAL:
${promptValue(labBlueprint.manualContent)}

EXPERIMENT-SPECIFIC GRADING RUBRIC:
${promptValue(experimentRubric)}
`;
}

function buildStudentSubmission(studentData, isStation) {
    if (isStation) {
        return `
STUDENT SUBMISSION:

Procedure:
${promptValue(studentData.procedure, 'Blank')}

Observations and measurements:
${promptValue(studentData.observations, 'Blank')}

Calculations:
${promptValue(studentData.calculations, 'Blank')}

Precautions and conclusion:
${promptValue(studentData.precautions, 'Blank')}

Other submitted information:
${promptValue(studentData)}
`;
    }

    return `
STUDENT SUBMISSION:

Logged observations:
${promptValue(studentData.studentObservations)}

Virtual apparatus state:
${promptValue(studentData.experimentState)}

Data table:
${promptValue(studentData.tableData)}

Calculations:
${promptValue(studentData.calculations)}

Slope formula:
${promptValue(studentData.slopeFormula)}

Final slope:
${promptValue(studentData.slope)}

Precautions:
${promptValue(studentData.precautions)}

Inferences and deductions:
${promptValue(studentData.inferences)}

Complete submitted data:
${promptValue(studentData)}
`;
}

async function evaluateLab(studentData, labBlueprint) {
    try {
        const apiKey = process.env.GEMINI_API_KEY;

        if (!apiKey) {
            throw new Error('GEMINI_API_KEY is missing from .env file.');
        }

        if (!labBlueprint || !studentData) {
            throw new Error('Experiment details or student submission are missing.');
        }

        console.log(
            `[AI System] Initiating grading sequence for ${labBlueprint.subject} (${labBlueprint.experimentCode})...`
        );

        // 1. FETCH AVAILABLE GEMINI MODELS
        const modelRequest = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`
        );

        if (!modelRequest.ok) {
            throw new Error(
                `Gemini model-list request failed with status ${modelRequest.status}.`
            );
        }

        const modelData = await modelRequest.json();

        if (!modelData.models) {
            console.error('API Key rejection details:', modelData);
            throw new Error('Failed to fetch model list. Verify your API key.');
        }

        // 2. SELECT A TEXT-CAPABLE GEMINI MODEL
        // Keep audio-only TTS and incompatible models out of the selection.
        const eligibleModels = modelData.models.filter(modelInfo => {
            const name = (modelInfo.name || '').toLowerCase();

            return (
                name.includes('gemini') &&
                modelInfo.supportedGenerationMethods &&
                modelInfo.supportedGenerationMethods.includes('generateContent') &&
                !name.includes('tts') &&
                !name.includes('audio') &&
                !name.includes('embedding') &&
                !name.includes('image-generation')
            );
        });

        if (!eligibleModels.length) {
            throw new Error(
                'No suitable text-generation Gemini models are available for AI grading.'
            );
        }

        // Prefer stable Flash models when available.
        const preferredModels = [
            'models/gemini-2.5-flash',
            'models/gemini-2.0-flash',
            'models/gemini-1.5-flash'
        ];

        const activeModelInfo =
            preferredModels
                .map(name => eligibleModels.find(modelInfo => modelInfo.name === name))
                .find(Boolean) || eligibleModels[0];

        const activeModelName = activeModelInfo.name.replace('models/', '');

        console.log(
            `[AI System] Selected text-generation model: ${activeModelName}`
        );

        // 3. INITIALIZE GEMINI
        const genAI = new GoogleGenerativeAI(apiKey);

        const model = genAI.getGenerativeModel({
            model: activeModelName,
            generationConfig: {
                responseMimeType: 'application/json'
            }
        });

        // 4. PREPARE THE EXPERIMENT AND MARK ALLOCATION
        const experimentType = String(labBlueprint.experimentType || '').trim().toLowerCase();
        const category = String(labBlueprint.category || '').trim().toLowerCase();
        const experimentCode = String(labBlueprint.experimentCode || '').trim();

        // Support older station records that may not have experimentType populated.
        const isStation =
            experimentType === 'station' ||
            category === 'station' ||
            category === 'stations' ||
            /^s\d*(?:v\d+)?:/i.test(experimentCode) ||
            studentData.isStation === true;

        const maxMarks = getExperimentMaxMarks(labBlueprint, isStation);

        const experimentRubric =
            labBlueprint.aiGradingRubric ||
            labBlueprint.gradingRubric ||
            'Use the experiment instructions and appropriate GCE A-Level scientific marking criteria.';

        const experimentContext = buildExperimentContext(
            labBlueprint,
            experimentRubric,
            maxMarks
        );

        const studentSubmission = buildStudentSubmission(
            studentData,
            isStation
        );

        // 5. SUBJECT-SPECIFIC EXAMINER INSTRUCTIONS
        let subjectInstructions = '';

        if (labBlueprint.subject === 'Biology') {
            subjectInstructions = `
BIOLOGY MARKING REQUIREMENTS:

1. Assess the student's actual observations against the expected biological
   reactions and results in the experiment rubric.
2. Check identification of colour changes, test results, structures,
   physiological reactions and biological deductions where relevant.
3. Distinguish between an observation and an explanation. Do not award
   observation marks merely because the student gives a correct theory.
4. Assess controls, variables, procedure and conclusions when required.
5. For experiments involving reagents, check whether the student identified
   the correct reagent and described the expected result.
6. If observations are blank, do not invent results on the student's behalf.
`;

        } else if (labBlueprint.subject === 'Chemistry') {
            subjectInstructions = `
CHEMISTRY MARKING REQUIREMENTS:

1. Assess every component required by this specific experiment using its
   instructions, table structure, calculations block and grading rubric.

2. Where a data table is provided, assess its entries as part of the
   experiment. Check readings, observations, units, consistency and
   required precision.

3. Award appropriate credit for correct table entries independently
   of whether the student completes the later calculations. Do not let
   missing calculations erase marks earned in other sections.

4. Do not award excessive marks simply because a table contains entries.
   Award only the credit justified by the experiment's existing criteria.

5. Assess calculations separately using the student's submitted data.
   Check formulae, substitutions, mole ratios, equations, units and
   final answers where relevant.

6. For experiments with multiple tables, stages or reaction steps,
   assess each required component. Do not overlook any of them.

7. For qualitative analysis, assess the required tests, observations,
   inferences and deductions. Do not apply titration-table criteria
   to experiments where they are irrelevant.

8. Do not invent mark allocations, increase section weightings or
   change the experiment's maximum marks. Follow its existing rubric.

9. In the feedback, explain the student's performance in each relevant
   section, including the table where one is provided.

10. Do not assume values the student has not supplied. Explain the
    correct calculation method when sufficient data is available.
`;

        } else {
            subjectInstructions = `
PHYSICS MARKING REQUIREMENTS:

1. Assess readings against the experiment's expected table structure.
2. Check the relationship between measured quantities and expected trends.
3. Verify calculations, formulae, substitutions, units and final answers.
4. Where a graph or slope is required, assess the method and result against
   the experiment's actual rubric.
5. Assess precautions and deductions where required.
6. Do not invent readings or assume that an unsubmitted graph is correct.
`;
        }

        if (isStation) {
            subjectInstructions = `
PHYSICS STATION MARKING REQUIREMENTS:

1. Assess the procedure against the apparatus and station instructions.
2. Check the submitted observations and measurements for scientific sense.
3. Assess calculations and conclusions against the station rubric.
4. Check relevant precautions.
5. Award marks only for work actually submitted.
`;
        }

        // 6. MASTER CHIEF EXAMINER INSTRUCTIONS
        const prompt = `
You are a strict, fair and constructive Cameroon GCE
Advanced Level Chief Examiner assessing a virtual practical experiment.

You must follow the Cameroon GCE Advanced Level practical
curriculum and the experiment-specific marking criteria supplied.
Do not describe this platform's examinations as Cambridge examinations.

Your responsibility is to assess the student's actual work accurately
and teach them how to improve.

${experimentContext}

${studentSubmission}

${subjectInstructions}

GENERAL MARKING RULES:

1. Use the experiment-specific instructions, table structure, manual,
   calculations block and grading rubric supplied above.

2. Do not replace the experiment's own marking criteria with a generic
   practical science rubric.

3. Award marks only for scientifically correct work supported by the
   student's actual submission.

4. Do not invent observations, measurements, calculations or results.

5. A completely blank submission must receive zero where no marks can
   be justified by the marking criteria.

6. Do not award marks for information the student did not provide.

7. Accept scientifically equivalent wording where appropriate.

8. Assess every section required by this particular experiment.

9. Do not penalize a student for a section that the experiment does not
   require or that was not made available to them.

10. Use the experiment's actual mark allocation. The maximum is
    ${maxMarks} marks.

DETAILED FEEDBACK REQUIREMENTS:

For each relevant section, explain:

- What the student did correctly.
- What was incorrect, incomplete or missing.
- Why an answer is scientifically incorrect, where applicable.
- What a correct answer should contain.
- How the student can improve their next attempt.

For calculations, show the correct formula, substitution, working,
units and final answer whenever the student's data allows it.

For practical observations, explain the expected result and why it occurs.
Clearly distinguish the expected result from what the student actually
recorded.

If an observation or answer is blank, identify the missing requirement
and explain what the student was expected to record.

Be firm and demanding where necessary, but remain professional,
constructive and educational. Never insult the student.

SCORING:

- Return a numeric score from 0 to ${maxMarks}.
- Do not exceed ${maxMarks}.
- Do not award marks based on effort or assumptions.
- A score of zero is valid when the submission earns no marks.
- The score must agree with the weaknesses and strengths explained
  in the feedback.

OUTPUT:

Return valid JSON only, with exactly these two keys:
IMPORTANT JSON FORMATTING RULE:

The feedback value is a JSON string.
Every backslash used in mathematical expressions must be
properly escaped according to JSON string rules.
Never return malformed JSON or unescaped LaTeX commands.
Do not place Markdown code fences around the JSON response.

{
    "score": 0,
    "feedback": "<h3>Chief Examiner's Assessment</h3><p>...</p><h3>Detailed Marking</h3><p>...</p><h3>Scientific Explanations</h3><p>...</p><h3>Areas for Improvement</h3><ul><li>...</li></ul><h3>Final Examiner's Verdict</h3><p>...</p>"
}

The feedback must be detailed, experiment-specific and based on the
student's actual submission. Do not return a short generic paragraph.
`;

        // 7. GENERATE THE EVALUATION
        const result = await generateEvaluationWithRetry(model, prompt);

        const responseText = result.response.text();

        const evaluation = parseGeminiEvaluation(responseText);

        // 8. VALIDATE THE SCORE AND RESPONSE
        const numericScore = Number(evaluation.score);

        if (!Number.isFinite(numericScore)) {
            throw new Error('Gemini returned an invalid numeric score.');
        }

        const validatedScore = Math.min(
            maxMarks,
            Math.max(0, numericScore)
        );

        if (
            typeof evaluation.feedback !== 'string' ||
            !evaluation.feedback.trim()
        ) {
            throw new Error('Gemini returned empty examiner feedback.');
        }

        return {
            score: validatedScore,
            maxMarks: maxMarks,
            feedback: evaluation.feedback
        };

    } catch (error) {
        console.error('[Gemini Evaluation Error]', {
            message: error.message,
            status: error.status || error.response?.status,
            stack: error.stack
        });

        // Preserve the original error and HTTP status for the route.
        if (!error.status && error.response?.status) {
            error.status = error.response.status;
        }

        throw error;
    }
}

module.exports = { evaluateLab };
