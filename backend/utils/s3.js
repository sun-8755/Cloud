/* ============================================================
   S3 파일 업로드·다운로드 (presigned URL)
   - .env 에 S3_BUCKET (와 AWS_REGION) 을 넣고, EC2 에 S3 권한이 있는 IAM 역할을
     연결해야 동작해요. 설정 전에는 업로드/다운로드 요청에 안내 오류를 돌려줘요.
   - 필요한 패키지: npm install @aws-sdk/client-s3 @aws-sdk/s3-request-presigner
   ============================================================ */
const { E } = require('./grove');

let sdk = null;
const load = () => {
    if (!process.env.S3_BUCKET) {
        throw E(400, 'NOT_CONFIGURED', '파일 저장소(S3)가 아직 설정되지 않았어요. 관리자에게 문의해 주세요.');
    }
    if (!sdk) {
        try {
            const s3 = require('@aws-sdk/client-s3');
            const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
            // ※ SDK v3 최신 버전은 업로드 주소에 '빈 파일 기준 체크섬'을 자동으로 붙여서,
            //   브라우저가 실제 파일을 올리면 S3가 400(BadDigest/서명 불일치)으로 거절해요.
            //   필요할 때만 체크섬을 쓰도록 꺼 둬야 presigned PUT 업로드가 돼요.
            sdk = {
                s3, getSignedUrl,
                client: new s3.S3Client({
                    region: process.env.AWS_REGION || 'ap-northeast-2',
                    requestChecksumCalculation: 'WHEN_REQUIRED',
                    responseChecksumValidation: 'WHEN_REQUIRED'
                })
            };
        } catch (e) {
            throw E(400, 'NOT_CONFIGURED', '서버에 S3 라이브러리가 설치되지 않았어요. (npm install 필요)');
        }
    }
    return sdk;
};

// 업로드용 임시 주소 (PUT)
const presignUpload = async (key, contentType) => {
    const { s3, getSignedUrl, client } = load();
    const cmd = new s3.PutObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key, ContentType: contentType });
    return getSignedUrl(client, cmd, { expiresIn: 300 });
};

// 다운로드용 임시 주소 (GET) — 한글 파일 이름이 깨지지 않게 지정
const presignDownload = async (key, fileName) => {
    const { s3, getSignedUrl, client } = load();
    const cmd = new s3.GetObjectCommand({
        Bucket: process.env.S3_BUCKET,
        Key: key,
        ResponseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(fileName || 'download')}`
    });
    return getSignedUrl(client, cmd, { expiresIn: 300 });
};

module.exports = { presignUpload, presignDownload };
