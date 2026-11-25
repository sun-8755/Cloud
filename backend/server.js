const express = require('express');

const app = express();

// JSON 데이터 전달 설정
app.use(express.json());

// 기본 주소 접속
app.get('/', (req, res) => {
    res.send('Grove Backend Server');
});

// 테스트 API
app.get('/api/test', (req, res) => {
    res.json({
        message: 'Grove API 연결 성공!',
        status: 'success'
    });
});

app.listen(3000, () => {
    console.log('Grove 서버가 실행되었습니다!');
});