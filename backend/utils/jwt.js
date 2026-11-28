
const jwt = require('jsonwebtoken');

// JWT 토큰 발급
const generateToken = (user) => {
    return jwt.sign(
        {
            id: user.id,
            email: user.email
        },
        process.env.JWT_SECRET,
        {
            expiresIn: '7d'
        }
    );
};

module.exports = generateToken;
