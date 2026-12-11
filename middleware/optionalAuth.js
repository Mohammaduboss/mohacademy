
const jwt = require('jsonwebtoken');
const Student = require('../models/student');

module.exports = async (req, res, next) => {
    req.student = null;

    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : null;

    const token = req.header('x-auth-token') || bearerToken;

    // Allow guests to access public resources.
    if (!token) {
        return next();
    }

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        const studentId =
            decoded.student?.id ||
            decoded.student?._id ||
            decoded.id ||
            decoded.studentId;

        if (!studentId) {
            return res.status(401).json({
                message: 'Invalid student session.'
            });
        }

        const student = await Student.findById(studentId);

        if (!student) {
            return res.status(401).json({
                message: 'Student account not found. Please log in again.'
            });
        }

        req.student = student;
        next();

    } catch (error) {
        return res.status(401).json({
            message: 'Your session is invalid or has expired. Please log in again.'
        });
    }
};
