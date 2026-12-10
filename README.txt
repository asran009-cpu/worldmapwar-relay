World Map War — 온라인 멀티 서버 (중계기)

1) 내 컴퓨터에서 시험
   Node.js 18 이상 설치 → 이 폴더에서:  npm install  →  npm start
   게임 주소 뒤에  ?mp=ws://localhost:8787  을 붙여 열면 '온라인 멀티' 버튼이 이 서버에 붙습니다.

2) 인터넷에 올리기 (무료 예: Render.com / Railway / Fly.io)
   - 이 폴더를 GitHub 저장소로 올림 → Render에서 "New Web Service" → 저장소 선택
   - Build: npm install   Start: npm start   (포트는 PORT 환경변수로 자동)
   - 생긴 주소가 https://xxxx.onrender.com 이면 게임 쪽 주소는  wss://xxxx.onrender.com
   - 게임 HTML 맨 위 <script> 안에  window.MP_URL = "wss://xxxx.onrender.com";  한 줄 추가
     (또는 게임 주소 뒤에 ?mp=wss://xxxx.onrender.com)

3) 규칙
   - 서버는 모드마다 1개 (1830 · 1910 · 1936 · 1962 · 2014), 서버당 최대 200명 (MAXP 환경변수로 변경)
   - 처음 들어온 사람의 브라우저가 게임을 계산(방장). 방장이 나가면 다음 사람이 이어 받음
   - 사람이 없는 나라는 AI. 시간 배속 고정. 30분마다 초기화 투표(30초)
   - 무료 서버는 한동안 아무도 없으면 잠들어 첫 접속이 30초쯤 걸릴 수 있음

4) AI 학습 데이터 보관 (깃허브) — v2
   게임이 배운 대화(AI 학습 데이터)를 이 서버가 받아 모아 두고, 5분마다 깃허브 저장소에 커밋합니다.
   깃허브 토큰은 서버(Render) 환경변수에만 넣습니다. 게임 파일에는 넣지 않으니 아무도 볼 수 없습니다.
   - 깃허브에서 데이터용 저장소를 하나 만듭니다 (예: worldmapwar-data, 비공개 가능)
   - 깃허브 → Settings → Developer settings → Fine-grained tokens → 새 토큰
       저장소: 위 데이터 저장소 하나만 / 권한: Contents = Read and write
   - Render 서비스 → Environment 에 추가:
       GITHUB_TOKEN = (방금 만든 토큰)
       GITHUB_REPO  = 내아이디/worldmapwar-data
       (선택) GITHUB_PATH = data/learn.json   GITHUB_BRANCH = main   LEARN_SAVE_MIN = 5
   - 저장 후 서비스가 다시 시작되면 로그에 "learn: 깃허브에서 N 개 불러옴" 이 보입니다.
   주소: GET /learn (학습 데이터 목록) · POST /learn (게임이 새로 배운 것을 보냄, 접속 주소당 1분 30개까지)
   토큰을 안 넣으면 서버 메모리에만 보관하고, 서버가 다시 시작되면 사라집니다.
