
const express = require('express');
const {
    getUserById,
    updateUserProfile
} = require('../models/userModel');

const router = express.Router();

// Temporary endpoint to test the Profile Router
router.get('/test', (req, res) => {
    res.status(200).json({
        message: 'Patient Profile API is working'
    });
});

// Retrieve the authenticated patient's profile.
// Authentication middleware will be integrated
// when Member 5 completes the login system.

// Update the authenticated patient's profile.
// The patient ID must come from the verified
// login session, not from user-supplied input.

module.exports = router;
