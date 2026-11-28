
const errorMiddleware = (err, req, res, next) => {
    // 실제 오류 내용은 서버 터미널에서만 확인
    console.error('서버 내부 오류:', err);

    const statusCode =
        Number.isInteger(err.statusCode) &&
        err.statusCode >= 400 &&
        err.statusCode < 500
            ? err.statusCode
            : 500;

    // 클라이언트 오류만 구체적인 코드와 메시지를 전달
    const isClientError = statusCode < 500;

    return res.status(statusCode).json({
        error: {
            code: isClientError && typeof err.code === 'string'
                ? err.code
                : 'INTERNAL_SERVER_ERROR',

            message: isClientError && typeof err.message === 'string'
                ? err.message
                : '서버 내부 오류가 발생했습니다.'
        }
    });
};

module.exports = errorMiddleware;
