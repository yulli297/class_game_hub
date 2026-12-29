// =============================================================
//  살아남아라 상식퀴즈! — 자연스러운 3D 구름 위 하늘 경기장 & 각진 로봇 피규어
//  · PMREM 프로시저럴 하늘 환경반사 + ACESFilmic 톤매핑 + 3점 조명
//  · 일체형 곡선 2단 경기장 데크(Extrude+Hole), Lathe 기둥/풍선/대포/노즐,
//    TubeGeometry 곡선 난간/로프, 트러스+무지개 아치, 탱글한 베벨 64칸 발판,
//    소프트 구름 바다(3D 뭉게구름 + 부드러운 구름 레이어)
//  · 시안 B 비율·관절·어깨·부츠·등 뒤 파워팩까지 정교하게 깎은 3D 로봇 피규어
// =============================================================
(function (global) {
  const ROBOT_PALETTES = {
    cobalt:   { main: '#2F68D8', sub: '#F5BD2E', dark: '#1F3047', label: '코발트 블루' },
    mustard:  { main: '#F0AE1F', sub: '#2F68D8', dark: '#233146', label: '머스터드 옐로' },
    coral:    { main: '#E45247', sub: '#FFD86B', dark: '#2B2B3C', label: '코랄 레드' },
    mint:     { main: '#2FB37B', sub: '#FFE47A', dark: '#1E3330', label: '민트 그린' },
    lavender: { main: '#825FD6', sub: '#FFD05B', dark: '#282140', label: '라벤더' },
    orange:   { main: '#EE742B', sub: '#2E5E7A', dark: '#2D2522', label: '오렌지' },
    sky:      { main: '#339CE0', sub: '#F7C948', dark: '#1D334A', label: '스카이 블루' },
    peach:    { main: '#E87094', sub: '#FFE89E', dark: '#302336', label: '피치 핑크' },
  };

  const TILE_HEX = {
    red:    { top: '#E2322B', hi: '#FF5B52', side: '#A61C17', css: '#E2322B', name: '빨강' },
    yellow: { top: '#F5B311', hi: '#FFD54A', side: '#B87D04', css: '#F5B311', name: '노랑' },
    green:  { top: '#22AE55', hi: '#4AD47A', side: '#137838', css: '#22AE55', name: '초록' },
    blue:   { top: '#1E80E5', hi: '#4DA6FF', side: '#1054A3', css: '#1E80E5', name: '파랑' },
  };

  // sRGB 출력 파이프라인에서도 색이 연하게 바래지 않도록 정확한 선형 색 변환
  function srgbMat(THREE, opts) {
    const o = Object.assign({ envMapIntensity: 0.45 }, opts);
    if (o.color != null) {
      o.color = new THREE.Color(o.color);
      if (o.color.convertSRGBToLinear) o.color.convertSRGBToLinear();
    }
    return new THREE.MeshStandardMaterial(o);
  }

  // 입장 화면용 정교한 B. 각진 로봇 2D 미리보기
  function renderRobotPreview(canvas, colorKey, hatKey) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const pal = ROBOT_PALETTES[colorKey] || ROBOT_PALETTES.cobalt;
    const cx = w / 2;

    // 바닥 소프트 그림자
    const sh = ctx.createRadialGradient(cx, h - 18, 4, cx, h - 18, 42);
    sh.addColorStop(0, 'rgba(30, 50, 70, 0.28)');
    sh.addColorStop(1, 'rgba(30, 50, 70, 0)');
    ctx.fillStyle = sh;
    ctx.beginPath();
    ctx.ellipse(cx, h - 18, 42, 12, 0, 0, Math.PI * 2);
    ctx.fill();

    const outline = '#22364C';
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = outline;
    ctx.lineJoin = 'round';

    const drawChamfer = (x, y, bw, bh, cut, fill) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(x + cut, y);
      ctx.lineTo(x + bw - cut, y);
      ctx.lineTo(x + bw, y + cut);
      ctx.lineTo(x + bw, y + bh - cut);
      ctx.lineTo(x + bw - cut, y + bh);
      ctx.lineTo(x + cut, y + bh);
      ctx.lineTo(x, y + bh - cut);
      ctx.lineTo(x, y + cut);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };

    // 다리 + 무릎 관절 + 부츠
    drawChamfer(cx - 24, h - 58, 17, 34, 3, pal.main);
    drawChamfer(cx + 7, h - 58, 17, 34, 3, pal.main);
    drawChamfer(cx - 23, h - 46, 15, 9, 2, pal.dark);
    drawChamfer(cx + 8, h - 46, 15, 9, 2, pal.dark);
    drawChamfer(cx - 27, h - 30, 23, 12, 3, pal.sub);
    drawChamfer(cx + 4, h - 30, 23, 12, 3, pal.sub);

    // 어깨 + 팔
    drawChamfer(cx - 46, h - 98, 16, 14, 4, pal.sub);
    drawChamfer(cx + 30, h - 98, 16, 14, 4, pal.sub);
    drawChamfer(cx - 44, h - 86, 13, 28, 3, pal.main);
    drawChamfer(cx + 31, h - 86, 13, 28, 3, pal.main);
    drawChamfer(cx - 43, h - 62, 12, 10, 3, pal.dark);
    drawChamfer(cx + 31, h - 62, 12, 10, 3, pal.dark);

    // 허리 + 갑옷 몸통
    drawChamfer(cx - 22, h - 64, 44, 11, 2, pal.dark);
    drawChamfer(cx - 29, h - 102, 58, 42, 8, pal.main);
    drawChamfer(cx - 18, h - 92, 36, 20, 4, pal.sub);
    drawChamfer(cx - 8, h - 108, 16, 8, 2, pal.dark);

    // 귀 헤드폰
    drawChamfer(cx - 45, h - 142, 12, 24, 4, pal.sub);
    drawChamfer(cx + 33, h - 142, 12, 24, 4, pal.sub);

    // 각진 헬멧 머리
    drawChamfer(cx - 35, h - 158, 70, 52, 12, pal.main);
    drawChamfer(cx - 24, h - 163, 48, 8, 3, pal.sub);
    // 바이저
    drawChamfer(cx - 26, h - 144, 52, 25, 6, pal.dark);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(cx - 16, h - 137, 10, 11);
    ctx.fillRect(cx + 6, h - 137, 10, 11);

    const topY = h - 163;
    if (hatKey === 'crown') {
      ctx.fillStyle = '#F6B93B';
      ctx.beginPath();
      ctx.moveTo(cx - 18, topY);
      ctx.lineTo(cx - 20, topY - 21);
      ctx.lineTo(cx - 7, topY - 11);
      ctx.lineTo(cx, topY - 25);
      ctx.lineTo(cx + 7, topY - 11);
      ctx.lineTo(cx + 20, topY - 21);
      ctx.lineTo(cx + 18, topY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (hatKey === 'flag') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(cx - 2, topY - 27, 4, 27);
      ctx.strokeRect(cx - 2, topY - 27, 4, 27);
      ctx.fillStyle = '#E55039';
      ctx.beginPath();
      ctx.moveTo(cx + 2, topY - 27);
      ctx.lineTo(cx + 24, topY - 19);
      ctx.lineTo(cx + 2, topY - 11);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (hatKey === 'sprout') {
      ctx.fillStyle = '#2ECC71';
      ctx.fillRect(cx - 2, topY - 16, 4, 16);
      ctx.beginPath();
      ctx.ellipse(cx - 10, topY - 18, 10, 6, -0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(cx + 10, topY - 18, 10, 6, 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (hatKey === 'bolt') {
      ctx.fillStyle = '#F4C430';
      ctx.beginPath();
      ctx.moveTo(cx + 4, topY - 28);
      ctx.lineTo(cx - 10, topY - 13);
      ctx.lineTo(cx, topY - 13);
      ctx.lineTo(cx - 4, topY);
      ctx.lineTo(cx + 10, topY - 16);
      ctx.lineTo(cx, topY - 16);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (hatKey === 'star') {
      ctx.fillStyle = '#FFD166';
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 === 0 ? 14 : 6.5;
        const px = cx + Math.cos(a) * r;
        const py = topY - 14 + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.fillStyle = pal.sub;
      ctx.fillRect(cx - 3, topY - 16, 6, 16);
      ctx.strokeRect(cx - 3, topY - 16, 6, 16);
      drawChamfer(cx - 7, topY - 25, 14, 11, 3, pal.sub);
    }
  }

  // ===== 지오메트리 도우미 =====
  function makeRoundedRectShape(THREE, w, h, r) {
    const s = new THREE.Shape();
    const x = -w / 2;
    const y = -h / 2;
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y);
    s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r);
    s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h);
    s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r);
    s.quadraticCurveTo(x, y, x + r, y);
    return s;
  }

  function makeRoundedRectPath(THREE, w, h, r) {
    const p = new THREE.Path();
    const x = -w / 2;
    const y = -h / 2;
    p.moveTo(x + r, y);
    p.lineTo(x + w - r, y);
    p.quadraticCurveTo(x + w, y, x + w, y + r);
    p.lineTo(x + w, y + h - r);
    p.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    p.lineTo(x + r, y + h);
    p.quadraticCurveTo(x, y + h, x, y + h - r);
    p.lineTo(x, y + r);
    p.quadraticCurveTo(x, y, x + r, y);
    return p;
  }

  function makeBevelBoxGeo(THREE, w, h, d, r, bevel) {
    const shape = makeRoundedRectShape(THREE, Math.max(0.02, w - bevel * 2), Math.max(0.02, h - bevel * 2), Math.min(r, w * 0.35, h * 0.35));
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(0.02, d - bevel * 2),
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 3,
      curveSegments: 8,
    });
    geo.center();
    return geo;
  }

  function makeStarShape(THREE, outerR, innerR) {
    const s = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? outerR : innerR;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) s.moveTo(px, py); else s.lineTo(px, py);
    }
    s.closePath();
    return s;
  }

  class Arena3D {
    constructor(container, opts) {
      this.container = container;
      this.mode = (opts && opts.mode) || 'teacher';
      this.myId = null;
      this.overviewMode = false;
      this.state = null;
      this.players = new Map();
      this.tiles = [];
      this.tileTextures = {};
      this.clouds = [];
      this.balloons = [];
      this.thrusters = [];
      this.drones = [];
      this.stageLights = [];
      this.podiumGroup = null;
      this.podiumConfettiTimer = 0;
      this.effects = [];
      this.confetti = [];
      this.faceTextures = {};
      this.disposed = false;
      this.fallback2d = false;
      this.lastBoardKey = '';
      this.lastScreenKey = '';
      this.rafId = 0;

      if (global.THREE) {
        try {
          this.initThree();
        } catch (e) {
          console.warn('[Arena3D] WebGL 초기화 실패, 2D 폴백으로 전환:', e);
          this.init2DFallback();
        }
      } else {
        this.init2DFallback();
      }
      this.startLoop();
    }

    setMyId(id) { this.myId = id; }
    setOverview(v) { this.overviewMode = !!v; }

    // ===== Three.js 고급 PBR 3D 초기화 =====
    initThree() {
      const THREE = global.THREE;
      const w = Math.max(320, this.container.clientWidth || 1280);
      const h = Math.max(240, this.container.clientHeight || 800);

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x1D7BE0);
      this.scene.fog = new THREE.Fog(0x7CC3FA, 78, 175);

      this.camera = new THREE.PerspectiveCamera(40, w / h, 0.2, 190);
      this.camera.position.set(4, 7.6, 17.6);
      this.camLook = new THREE.Vector3(4, 2.0, 1.2);
      this.camera.lookAt(this.camLook);

      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
      this.renderer.setSize(w, h);
      this.renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      if (THREE.ACESFilmicToneMapping != null) {
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 0.94;
      }
      if (THREE.sRGBEncoding != null) {
        this.renderer.outputEncoding = THREE.sRGBEncoding;
      }

      this.container.innerHTML = '';
      this.container.appendChild(this.renderer.domElement);

      // 프로시저럴 하늘·구름 PBR 환경반사맵 생성
      this.buildEnvMap();

      // 구름·배경에 입체 그림자가 뚜렷하게 지도록 깊이 있는 3점 조명
      const hemi = new THREE.HemisphereLight(0xffffff, 0x3A82C9, 0.56);
      hemi.position.set(0, 26, 0);
      this.scene.add(hemi);

      const sun = new THREE.DirectionalLight(0xfff4d6, 1.08);
      sun.position.set(12, 22, 13);
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.camera.left = -13;
      sun.shadow.camera.right = 13;
      sun.shadow.camera.top = 13;
      sun.shadow.camera.bottom = -13;
      sun.shadow.camera.near = 2;
      sun.shadow.camera.far = 52;
      sun.shadow.bias = -0.0006;
      this.scene.add(sun);

      const rim = new THREE.DirectionalLight(0x74C0FC, 0.30);
      rim.position.set(-14, 10, -8);
      this.scene.add(rim);

      this.buildSkyDome();
      this.buildSharedTextures();
      this.buildFaceTextures();
      this.buildRobotSharedGeos();
      this.buildArenaFrame();
      this.buildStageAndScreen();
      this.buildPodium();
      this.buildTiles();
      this.buildCloudsAndIslands();

      this._onResize = () => this.resize();
      global.addEventListener('resize', this._onResize);
    }

    buildEnvMap() {
      const THREE = global.THREE;
      if (!THREE.PMREMGenerator) return;
      try {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 128;
        const g = c.getContext('2d');
        const grad = g.createLinearGradient(0, 0, 0, 128);
        grad.addColorStop(0.0, '#3D9BE9');
        grad.addColorStop(0.45, '#A7DCFF');
        grad.addColorStop(0.55, '#FFFFFF');
        grad.addColorStop(1.0, '#CBE6FA');
        g.fillStyle = grad;
        g.fillRect(0, 0, 256, 128);
        // 태양 소프트 스팟
        const s = g.createRadialGradient(180, 34, 4, 180, 34, 38);
        s.addColorStop(0, 'rgba(255, 252, 230, 1)');
        s.addColorStop(1, 'rgba(255, 252, 230, 0)');
        g.fillStyle = s;
        g.fillRect(0, 0, 256, 128);

        const tex = new THREE.CanvasTexture(c);
        tex.mapping = THREE.EquirectangularReflectionMapping;
        if (THREE.sRGBEncoding != null) tex.encoding = THREE.sRGBEncoding;
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        pmrem.compileEquirectangularShader();
        const rt = pmrem.fromEquirectangular(tex);
        this.scene.environment = rt.texture;
        tex.dispose();
        pmrem.dispose();
      } catch (e) {
        // 환경맵 실패해도 기본 조명으로 정상 동작
      }
    }

    resize() {
      if (this.disposed) return;
      const w = Math.max(320, this.container.clientWidth || 1280);
      const h = Math.max(240, this.container.clientHeight || 800);
      if (this.fallback2d && this.canvas2d) {
        this.canvas2d.width = w;
        this.canvas2d.height = h;
        return;
      }
      if (!this.renderer || !this.camera) return;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    }

    // 맑은 하늘 그라데이션 + 햇살 스카이돔
    buildSkyDome() {
      const THREE = global.THREE;
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 512;
      const g = c.getContext('2d');
      const grad = g.createLinearGradient(0, 0, 0, 512);
      grad.addColorStop(0.0, '#0945A8');
      grad.addColorStop(0.28, '#176FD6');
      grad.addColorStop(0.54, '#3B9BF2');
      grad.addColorStop(0.76, '#7CC6FA');
      grad.addColorStop(1.0, '#C8E9FF');
      g.fillStyle = grad;
      g.fillRect(0, 0, 512, 512);

      const sunGrad = g.createRadialGradient(135, 140, 8, 135, 140, 125);
      sunGrad.addColorStop(0, 'rgba(255, 250, 215, 0.65)');
      sunGrad.addColorStop(0.42, 'rgba(255, 244, 195, 0.20)');
      sunGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      g.fillStyle = sunGrad;
      g.fillRect(0, 0, 512, 512);

      const tex = new THREE.CanvasTexture(c);
      if (THREE.sRGBEncoding != null) tex.encoding = THREE.sRGBEncoding;
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(95, 32, 20),
        new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false })
      );
      dome.position.set(4, 2, 4);
      this.scene.add(dome);
    }

    // 탱글한 발판 텍스처 + 소프트 접촉 그림자 + 소프트 구름 텍스처
    buildSharedTextures() {
      const THREE = global.THREE;

      // 1) 발판별 탱글한 쿠션 하이라이트 텍스처
      Object.keys(TILE_HEX).forEach(key => {
        const info = TILE_HEX[key];
        const c = document.createElement('canvas');
        c.width = 128;
        c.height = 128;
        const g = c.getContext('2d');
        const rg = g.createRadialGradient(48, 44, 8, 64, 64, 78);
        rg.addColorStop(0, info.hi);
        rg.addColorStop(0.65, info.top);
        rg.addColorStop(1, info.side);
        g.fillStyle = rg;
        g.fillRect(0, 0, 128, 128);
        // 은은한 안쪽 베벨 테두리
        g.strokeStyle = 'rgba(255,255,255,0.28)';
        g.lineWidth = 6;
        g.strokeRect(8, 8, 112, 112);
        const tex = new THREE.CanvasTexture(c);
        if (THREE.sRGBEncoding != null) tex.encoding = THREE.sRGBEncoding;
        this.tileTextures[key] = tex;
      });

      // 2) 캐릭터 발밑 부드러운 접촉 그림자
      const sc = document.createElement('canvas');
      sc.width = 64;
      sc.height = 64;
      const sg = sc.getContext('2d');
      const sgrad = sg.createRadialGradient(32, 32, 4, 32, 32, 30);
      sgrad.addColorStop(0, 'rgba(24, 42, 64, 0.45)');
      sgrad.addColorStop(0.6, 'rgba(24, 42, 64, 0.16)');
      sgrad.addColorStop(1, 'rgba(24, 42, 64, 0)');
      sg.fillStyle = sgrad;
      sg.fillRect(0, 0, 64, 64);
      this.contactShadowTex = new THREE.CanvasTexture(sc);

      // 3) 부드러운 원경 구름 스프라이트 텍스처
      const cc = document.createElement('canvas');
      cc.width = 256;
      cc.height = 160;
      const cg = cc.getContext('2d');
      const drawPuff = (x, y, r, a) => {
        const pg = cg.createRadialGradient(x, y - r * 0.15, r * 0.12, x, y, r);
        pg.addColorStop(0, `rgba(255,255,255,${a})`);
        pg.addColorStop(0.65, `rgba(242,250,255,${a * 0.85})`);
        pg.addColorStop(1, 'rgba(220,240,255,0)');
        cg.fillStyle = pg;
        cg.beginPath();
        cg.arc(x, y, r, 0, Math.PI * 2);
        cg.fill();
      };
      drawPuff(85, 92, 54, 0.92);
      drawPuff(132, 74, 62, 0.96);
      drawPuff(178, 94, 52, 0.90);
      drawPuff(126, 102, 56, 0.90);
      this.cloudSpriteTex = new THREE.CanvasTexture(cc);
      if (THREE.sRGBEncoding != null) this.cloudSpriteTex.encoding = THREE.sRGBEncoding;
    }

    buildFaceTextures() {
      const THREE = global.THREE;
      const make = (kind) => {
        const c = document.createElement('canvas');
        c.width = 160;
        c.height = 80;
        const g = c.getContext('2d');
        const bg = g.createLinearGradient(0, 0, 0, 80);
        bg.addColorStop(0, '#1B2838');
        bg.addColorStop(1, '#26384E');
        g.fillStyle = bg;
        g.fillRect(0, 0, 160, 80);

        // 은은한 바이저 유리 반사선
        g.fillStyle = 'rgba(255,255,255,0.08)';
        g.fillRect(8, 6, 144, 16);

        g.strokeStyle = '#FFFFFF';
        g.fillStyle = '#FFFFFF';
        g.lineWidth = 8;
        g.lineCap = 'round';
        g.lineJoin = 'round';

        if (kind === 'happy') {
          g.strokeStyle = '#FFF59D';
          g.beginPath();
          g.moveTo(30, 52); g.lineTo(50, 26); g.lineTo(70, 52);
          g.moveTo(90, 52); g.lineTo(110, 26); g.lineTo(130, 52);
          g.stroke();
        } else if (kind === 'push') {
          g.strokeStyle = '#FFD166';
          g.beginPath();
          g.moveTo(34, 22); g.lineTo(64, 40); g.lineTo(34, 58);
          g.moveTo(126, 22); g.lineTo(96, 40); g.lineTo(126, 58);
          g.stroke();
        } else if (kind === 'pushed') {
          g.strokeStyle = '#FFAB73';
          g.strokeRect(36, 22, 28, 36);
          g.strokeRect(96, 22, 28, 36);
        } else if (kind === 'fall') {
          g.strokeStyle = '#FF6B6B';
          g.beginPath();
          g.moveTo(34, 22); g.lineTo(66, 58); g.moveTo(66, 22); g.lineTo(34, 58);
          g.moveTo(94, 22); g.lineTo(126, 58); g.moveTo(126, 22); g.lineTo(94, 58);
          g.stroke();
        } else {
          // 시안 B의 또렷한 각진 LED 눈
          this.roundRect(g, 38, 22, 24, 34, 5, true, false);
          this.roundRect(g, 98, 22, 24, 34, 5, true, false);
        }
        const tex = new THREE.CanvasTexture(c);
        if (THREE.sRGBEncoding != null) tex.encoding = THREE.sRGBEncoding;
        tex.needsUpdate = true;
        return tex;
      };
      ['normal', 'happy', 'push', 'pushed', 'fall'].forEach(k => { this.faceTextures[k] = make(k); });
    }

    // 로봇 공용 정교 지오메트리 (1회만 생성해 모든 학생 로봇이 공유 — 60fps 유지!)
    buildRobotSharedGeos() {
      const THREE = global.THREE;
      this.rGeo = {
        headShell: makeBevelBoxGeo(THREE, 0.54, 0.40, 0.46, 0.11, 0.055),
        headCap:   makeBevelBoxGeo(THREE, 0.36, 0.08, 0.32, 0.06, 0.02),
        visorFrame: makeBevelBoxGeo(THREE, 0.42, 0.22, 0.08, 0.05, 0.02),
        earOuter:  new THREE.CylinderGeometry(0.11, 0.11, 0.08, 16),
        earInner:  new THREE.CylinderGeometry(0.065, 0.065, 0.095, 16),
        neck:      new THREE.CylinderGeometry(0.11, 0.12, 0.10, 12),
        torso:     makeBevelBoxGeo(THREE, 0.46, 0.36, 0.34, 0.08, 0.045),
        chestPlate: makeBevelBoxGeo(THREE, 0.30, 0.17, 0.07, 0.03, 0.015),
        waist:     makeBevelBoxGeo(THREE, 0.34, 0.11, 0.27, 0.04, 0.02),
        packBody:  makeBevelBoxGeo(THREE, 0.32, 0.28, 0.15, 0.05, 0.025),
        packNozzle: new THREE.CylinderGeometry(0.045, 0.065, 0.09, 10),
        shoulder:  new THREE.SphereGeometry(0.095, 14, 12),
        upperArm:  makeBevelBoxGeo(THREE, 0.12, 0.16, 0.12, 0.03, 0.018),
        foreArm:   makeBevelBoxGeo(THREE, 0.11, 0.14, 0.11, 0.03, 0.018),
        hand:      new THREE.SphereGeometry(0.068, 12, 10),
        thigh:     makeBevelBoxGeo(THREE, 0.14, 0.15, 0.15, 0.03, 0.018),
        knee:      new THREE.SphereGeometry(0.075, 12, 10),
        boot:      makeBevelBoxGeo(THREE, 0.17, 0.13, 0.24, 0.04, 0.025),
      };
    }

    // ===== 일체형 유선형 2단 경기장 데크 + 곡선 난간 + 깃발 로프 + 라텍스 풍선 + 유선형 드론 =====
    buildArenaFrame() {
      const THREE = global.THREE;
      const g = new THREE.Group();

      const creamMat = srgbMat(THREE, { color: 0xf7efe0, roughness: 0.48, metalness: 0.04, envMapIntensity: 0.35 });
      const skyDeckMat = srgbMat(THREE, { color: 0x1a74d4, roughness: 0.36, metalness: 0.08, envMapIntensity: 0.42 });
      const goldTrimMat = srgbMat(THREE, { color: 0xeba10e, roughness: 0.28, metalness: 0.25, envMapIntensity: 0.5 });
      const peachRailMat = srgbMat(THREE, { color: 0xeb7f42, roughness: 0.38, metalness: 0.06, envMapIntensity: 0.38 });
      const whiteRailMat = srgbMat(THREE, { color: 0xfff5e0, roughness: 0.42, metalness: 0.05, envMapIntensity: 0.35 });

      // 1) 일체형 크림 화이트 1단 데크 (바깥 둥글고 안쪽 8×8 구멍!)
      const innerOuter = makeRoundedRectShape(THREE, 9.5, 9.5, 0.85);
      innerOuter.holes.push(makeRoundedRectPath(THREE, 8.12, 8.12, 0.18));
      const innerDeckGeo = new THREE.ExtrudeGeometry(innerOuter, {
        depth: 0.36, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 3, curveSegments: 16,
      });
      innerDeckGeo.rotateX(Math.PI / 2);
      const innerDeck = new THREE.Mesh(innerDeckGeo, creamMat);
      innerDeck.position.set(4, -0.02, 4);
      innerDeck.receiveShadow = true;
      g.add(innerDeck);

      // 2) 일체형 하늘색 2단 유선형 외곽 데크 + 금색 하단 림
      const outerShape = makeRoundedRectShape(THREE, 11.4, 11.2, 1.85);
      outerShape.holes.push(makeRoundedRectPath(THREE, 8.3, 8.3, 0.3));
      const outerDeckGeo = new THREE.ExtrudeGeometry(outerShape, {
        depth: 0.56, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.12, bevelSegments: 4, curveSegments: 20,
      });
      outerDeckGeo.rotateX(Math.PI / 2);
      const outerDeck = new THREE.Mesh(outerDeckGeo, skyDeckMat);
      outerDeck.position.set(4, -0.22, 4);
      outerDeck.receiveShadow = true;
      g.add(outerDeck);

      const trimGeo = new THREE.ExtrudeGeometry(outerShape, {
        depth: 0.18, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2, curveSegments: 20,
      });
      trimGeo.rotateX(Math.PI / 2);
      const trimMesh = new THREE.Mesh(trimGeo, goldTrimMat);
      trimMesh.position.set(4, -0.82, 4);
      g.add(trimMesh);

      // 네 모서리 추진 부스터 (LatheGeometry 유선형 제트 노즐)
      const nozzlePts = [
        new THREE.Vector2(0.05, 0.0),
        new THREE.Vector2(0.55, 0.0),
        new THREE.Vector2(0.50, 0.25),
        new THREE.Vector2(0.36, 0.55),
        new THREE.Vector2(0.45, 0.72),
      ];
      const nozzleGeo = new THREE.LatheGeometry(nozzlePts, 20);
      const silverMat = new THREE.MeshStandardMaterial({ color: 0xe3ecf5, roughness: 0.28, metalness: 0.45 });
      const flameMat = new THREE.MeshBasicMaterial({ color: 0xffae42, transparent: true, opacity: 0.85 });
      [[-0.85, -0.75], [8.85, -0.75], [-0.85, 8.75], [8.85, 8.75]].forEach(([x, z]) => {
        const nz = new THREE.Mesh(nozzleGeo, silverMat);
        nz.position.set(x, -1.62, z);
        g.add(nz);
        const flame = new THREE.Mesh(new THREE.ConeGeometry(0.36, 1.15, 16), flameMat);
        flame.rotation.x = Math.PI;
        flame.position.set(x, -2.15, z);
        g.add(flame);
        this.thrusters.push(flame);
      });

      // 3) LatheGeometry로 깎은 우아한 난간 기둥 + TubeGeometry 곡선 난간 + 자연스럽게 처진 깃발 로프
      const postPts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.18, 0.0),
        new THREE.Vector2(0.16, 0.14),
        new THREE.Vector2(0.10, 0.24),
        new THREE.Vector2(0.09, 0.92),
        new THREE.Vector2(0.15, 1.00),
        new THREE.Vector2(0.16, 1.10),
        new THREE.Vector2(0.0, 1.18),
      ];
      const postGeo = new THREE.LatheGeometry(postPts, 16);
      const flagColors = [0xd92b24, 0xf2aa00, 0x1aa34a, 0x1674db, 0xe54b82];
      const ropeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });

      [-1, 1].forEach(side => {
        const rx = side < 0 ? -1.15 : 9.15;
        const postZs = [-0.5, 1.7, 3.9, 6.1, 8.3];
        const railCurvePtsTop = [];
        const railCurvePtsMid = [];
        postZs.forEach((pz, idx) => {
          const curveOut = Math.sin((idx / 4) * Math.PI) * 0.28 * side;
          const px = rx + curveOut;
          const post = new THREE.Mesh(postGeo, goldTrimMat);
          post.position.set(px, -0.05, pz);
          post.castShadow = true;
          g.add(post);

          railCurvePtsTop.push(new THREE.Vector3(px, 0.80, pz));
          railCurvePtsMid.push(new THREE.Vector3(px, 0.42, pz));

          if (idx === 0 || idx === 2 || idx === 4) {
            const tall = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 1.65, 12), goldTrimMat);
            tall.position.set(px, 1.82, pz);
            g.add(tall);
            const fin = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 12), goldTrimMat);
            fin.position.set(px, 2.68, pz);
            g.add(fin);
          }
        });

        // 부드러운 곡선 2단 난간 파이프
        const topCurve = new THREE.CatmullRomCurve3(railCurvePtsTop);
        const midCurve = new THREE.CatmullRomCurve3(railCurvePtsMid);
        g.add(new THREE.Mesh(new THREE.TubeGeometry(topCurve, 28, 0.075, 10, false), peachRailMat));
        g.add(new THREE.Mesh(new THREE.TubeGeometry(midCurve, 28, 0.05, 8, false), whiteRailMat));

        // 자연스럽게 처진 로프 + 천 삼각 깃발 가랜드
        const flagShape = new THREE.Shape();
        flagShape.moveTo(-0.16, 0);
        flagShape.lineTo(0.16, 0);
        flagShape.lineTo(0, -0.34);
        flagShape.closePath();
        const flagGeo = new THREE.ShapeGeometry(flagShape);

        for (let seg = 0; seg < 2; seg++) {
          const pA = railCurvePtsTop[seg * 2];
          const pB = railCurvePtsTop[seg * 2 + 2];
          const midX = (pA.x + pB.x) * 0.5 + 0.08 * side;
          const midZ = (pA.z + pB.z) * 0.5;
          const ropeCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(pA.x, 2.55, pA.z),
            new THREE.Vector3(midX, 2.02, midZ),
            new THREE.Vector3(pB.x, 2.55, pB.z),
          ]);
          g.add(new THREE.Mesh(new THREE.TubeGeometry(ropeCurve, 18, 0.022, 6, false), ropeMat));

          const count = 8;
          for (let i = 1; i < count; i++) {
            const pt = ropeCurve.getPoint(i / count);
            const fl = new THREE.Mesh(
              flagGeo,
              srgbMat(THREE, { color: flagColors[(i + seg * 3) % flagColors.length], roughness: 0.48, side: THREE.DoubleSide })
            );
            fl.position.copy(pt);
            fl.rotation.y = Math.PI / 2;
            fl.rotation.z = side * 0.08;
            g.add(fl);
          }
        }
      });

      // 4) LatheGeometry 유광 라텍스 풍선 다발
      const bPts = [
        new THREE.Vector2(0.0, -0.36),
        new THREE.Vector2(0.05, -0.32),
        new THREE.Vector2(0.16, -0.22),
        new THREE.Vector2(0.30, -0.04),
        new THREE.Vector2(0.33, 0.14),
        new THREE.Vector2(0.24, 0.31),
        new THREE.Vector2(0.0, 0.38),
      ];
      const balloonGeo = new THREE.LatheGeometry(bPts, 18);
      const balloonClusters = [
        { x: -1.45, z: 7.5, cols: [0xd92b24, 0xf2aa00, 0x1aa34a] },
        { x: 9.45,  z: 7.5, cols: [0x1674db, 0xe54b82, 0xf2aa00] },
        { x: -1.55, z: 1.2, cols: [0xe54b82, 0x1674db, 0xf2aa00] },
        { x: 9.55,  z: 1.2, cols: [0x1aa34a, 0xd92b24, 0x7445d6] },
      ];
      const strMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      balloonClusters.forEach((cl, cIdx) => {
        cl.cols.forEach((col, i) => {
          const bg = new THREE.Group();
          const ox = (i - 1) * 0.38;
          const oy = 2.75 + (i % 2) * 0.45;
          const oz = (i % 2 === 0 ? -0.2 : 0.2);
          const bulb = new THREE.Mesh(
            balloonGeo,
            srgbMat(THREE, { color: col, roughness: 0.22, metalness: 0.05, envMapIntensity: 0.55 })
          );
          bg.add(bulb);
          const strCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(0, -0.36, 0),
            new THREE.Vector3(0.06 * (i - 1), -(oy - 0.8) * 0.5, 0.05),
            new THREE.Vector3(-ox * 0.35, -(oy - 0.65), -oz * 0.3),
          ]);
          bg.add(new THREE.Mesh(new THREE.TubeGeometry(strCurve, 8, 0.014, 5, false), strMat));
          bg.position.set(cl.x + ox, oy, cl.z + oz);
          g.add(bg);
          this.balloons.push({ group: bg, baseY: oy, phase: cIdx * 1.7 + i * 0.9 });
        });
      });

      // 5) 유선형 둥근 호버 드론 2대
      const droneBodyGeo = makeBevelBoxGeo(THREE, 1.25, 0.46, 0.92, 0.22, 0.12);
      const droneBandGeo = makeBevelBoxGeo(THREE, 1.30, 0.14, 0.96, 0.20, 0.04);
      [-3.1, 11.1].forEach((dx, idx) => {
        const dr = new THREE.Group();
        dr.add(new THREE.Mesh(droneBodyGeo, creamMat));
        const band = new THREE.Mesh(droneBandGeo, skyDeckMat);
        band.position.y = -0.02;
        dr.add(band);
        const topRing = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.06, 10, 20), goldTrimMat);
        topRing.rotation.x = Math.PI / 2;
        topRing.position.y = 0.26;
        dr.add(topRing);
        const glow = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.52, 14), flameMat);
        glow.rotation.x = Math.PI;
        glow.position.y = -0.48;
        dr.add(glow);
        dr.position.set(dx, 2.5, 1.0);
        dr.rotation.y = idx === 0 ? 0.38 : -0.38;
        g.add(dr);
        this.drones.push({ group: dr, baseY: 2.5, phase: idx * 2.1 });
      });

      this.scene.add(g);
    }

    // ===== 정교한 정면 무대 (계단식 반원 단상 · 트러스+무지개 아치 · 베벨 전광판 · 우퍼 스피커 · 나팔 색종이 대포) =====
    buildStageAndScreen() {
      const THREE = global.THREE;
      const g = new THREE.Group();

      const stageCream = srgbMat(THREE, { color: 0xfff2d6, roughness: 0.44 });
      const stagePink = srgbMat(THREE, { color: 0xee748e, roughness: 0.4 });
      const stageBlue = srgbMat(THREE, { color: 0x2686de, roughness: 0.36, metalness: 0.08 });
      const goldMat = srgbMat(THREE, { color: 0xf5b622, roughness: 0.28, metalness: 0.26 });
      const trussMat = srgbMat(THREE, { color: 0xc2d4e6, roughness: 0.32, metalness: 0.45 });

      // 1) 둥근 2단 반원 무대 단상
      const deckBase = new THREE.Mesh(makeBevelBoxGeo(THREE, 11.2, 0.72, 3.0, 0.65, 0.14), stageCream);
      deckBase.position.set(4, 0.08, -2.15);
      deckBase.receiveShadow = true;
      g.add(deckBase);

      const deckTrim = new THREE.Mesh(makeBevelBoxGeo(THREE, 11.5, 0.30, 3.2, 0.7, 0.08), stagePink);
      deckTrim.position.set(4, -0.36, -2.15);
      g.add(deckTrim);

      const deckStep = new THREE.Mesh(new THREE.CylinderGeometry(2.75, 2.95, 0.34, 32), stageCream);
      deckStep.scale.set(1.32, 1, 0.56);
      deckStep.position.set(4, 0.52, -1.78);
      deckStep.receiveShadow = true;
      g.add(deckStep);

      const stepRim = new THREE.Mesh(new THREE.TorusGeometry(2.85, 0.06, 10, 36), goldMat);
      stepRim.rotation.x = Math.PI / 2;
      stepRim.scale.set(1.32, 0.56, 1);
      stepRim.position.set(4, 0.66, -1.78);
      g.add(stepRim);

      // 무대 앞쪽 따뜻한 전구 13개
      for (let i = 0; i < 13; i++) {
        const bulb = new THREE.Mesh(
          new THREE.SphereGeometry(0.095, 10, 10),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xfff3a8 : 0xffffff })
        );
        bulb.position.set(-0.2 + i * 0.7, 0.48, -0.78);
        g.add(bulb);
        this.stageLights.push(bulb);
      }

      // 2) 초대형 5색 무지개 아치 + 뒤쪽 은색 트러스 철골 아치
      const rainbowCols = [0xe63b32, 0xf57c20, 0xf7bd18, 0x28b55c, 0x2485e6];
      rainbowCols.forEach((col, i) => {
        const rad = 5.65 - i * 0.27;
        const arch = new THREE.Mesh(
          new THREE.TorusGeometry(rad, 0.14, 14, 48, Math.PI),
          srgbMat(THREE, { color: col, roughness: 0.38, metalness: 0.04 })
        );
        arch.position.set(4, 0.9, -3.22);
        g.add(arch);
      });

      // 은색 트러스 철골 아치 (안쪽/바깥쪽 2중 파이프 + 방사형 지지대)
      const tOuter = new THREE.Mesh(new THREE.TorusGeometry(4.42, 0.065, 8, 36, Math.PI), trussMat);
      tOuter.position.set(4, 0.9, -2.95);
      const tInner = new THREE.Mesh(new THREE.TorusGeometry(3.98, 0.065, 8, 36, Math.PI), trussMat);
      tInner.position.set(4, 0.9, -2.95);
      g.add(tOuter, tInner);
      for (let i = 0; i <= 12; i++) {
        const a = (i / 12) * Math.PI;
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.46, 6), trussMat);
        strut.position.set(4 + Math.cos(a) * 4.2, 0.9 + Math.sin(a) * 4.2, -2.95);
        strut.rotation.z = a - Math.PI / 2;
        g.add(strut);
      }

      // 3) 둥근 베벨 대형 LED 전광판 프레임
      const frameOuter = new THREE.Mesh(makeBevelBoxGeo(THREE, 9.0, 4.65, 0.46, 0.38, 0.10), stageBlue);
      frameOuter.position.set(4, 3.15, -2.78);
      frameOuter.castShadow = true;
      g.add(frameOuter);

      const frameGold = new THREE.Mesh(makeBevelBoxGeo(THREE, 8.62, 4.26, 0.50, 0.32, 0.08), goldMat);
      frameGold.position.set(4, 3.15, -2.74);
      g.add(frameGold);

      // 꼭대기 둥근 베벨 황금 별 3개
      const bigStarGeo = new THREE.ExtrudeGeometry(makeStarShape(THREE, 0.64, 0.32), {
        depth: 0.18, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 3,
      });
      bigStarGeo.center();
      const bigStar = new THREE.Mesh(bigStarGeo, goldMat);
      bigStar.position.set(4, 5.82, -2.62);
      g.add(bigStar);
      this.stageStar = bigStar;

      const smStarGeo = new THREE.ExtrudeGeometry(makeStarShape(THREE, 0.39, 0.20), {
        depth: 0.14, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 3,
      });
      smStarGeo.center();
      [-1.18, 1.18].forEach(ox => {
        const st = new THREE.Mesh(smStarGeo, goldMat);
        st.position.set(4 + ox, 5.62, -2.62);
        st.rotation.z = ox < 0 ? 0.24 : -0.24;
        g.add(st);
      });

      // 4) 둥근 베벨 스피커 타워 2대 + 나팔형 색종이 대포 2문
      const spkGeo = makeBevelBoxGeo(THREE, 1.02, 1.92, 0.96, 0.18, 0.08);
      const spkBodyMat = srgbMat(THREE, { color: 0x6b4eb5, roughness: 0.4, metalness: 0.1 });
      const spkConeMat = srgbMat(THREE, { color: 0x1e1830, roughness: 0.55 });
      const spkCenterMat = srgbMat(THREE, { color: 0xf5b622, roughness: 0.3, metalness: 0.25 });

      const cannonPts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.18, 0.02),
        new THREE.Vector2(0.24, 0.20),
        new THREE.Vector2(0.22, 0.62),
        new THREE.Vector2(0.32, 0.94),
        new THREE.Vector2(0.35, 1.02),
        new THREE.Vector2(0.26, 1.02),
      ];
      const cannonGeo = new THREE.LatheGeometry(cannonPts, 20);
      const cannonMat = srgbMat(THREE, { color: 0xea7520, roughness: 0.34, metalness: 0.18 });

      [-0.65, 8.65].forEach((sx, idx) => {
        const spk = new THREE.Mesh(spkGeo, spkBodyMat);
        spk.position.set(sx, 1.42, -2.18);
        spk.castShadow = true;
        g.add(spk);

        [1.82, 1.06].forEach((cy, wi) => {
          const rOuter = wi === 0 ? 0.27 : 0.33;
          const ring = new THREE.Mesh(new THREE.TorusGeometry(rOuter, 0.055, 10, 22), goldMat);
          ring.position.set(sx, cy, -1.70);
          const cone = new THREE.Mesh(new THREE.CylinderGeometry(rOuter * 0.88, rOuter * 0.45, 0.10, 20), spkConeMat);
          cone.rotation.x = Math.PI / 2;
          cone.position.set(sx, cy, -1.73);
          const dome = new THREE.Mesh(new THREE.SphereGeometry(rOuter * 0.34, 12, 10), spkCenterMat);
          dome.position.set(sx, cy, -1.70);
          g.add(ring, cone, dome);
        });

        // 색종이 대포 + 받침대
        const dir = idx === 0 ? 1 : -1;
        const cx = sx - dir * 1.05;
        const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, 0.34, 14), stageBlue);
        stand.position.set(cx, 0.62, -1.65);
        const barrel = new THREE.Mesh(cannonGeo, cannonMat);
        barrel.position.set(cx, 0.72, -1.65);
        barrel.rotation.z = -dir * 0.52;
        barrel.rotation.x = 0.22;
        g.add(stand, barrel);
      });

      // 5) 고해상도 3D 전광판 스크린 (CanvasTexture 1280×640)
      this.screenCanvas = document.createElement('canvas');
      this.screenCanvas.width = 1280;
      this.screenCanvas.height = 640;
      this.screenTex = new THREE.CanvasTexture(this.screenCanvas);
      if (THREE.sRGBEncoding != null) this.screenTex.encoding = THREE.sRGBEncoding;
      const screenMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(8.18, 3.86),
        new THREE.MeshBasicMaterial({ map: this.screenTex })
      );
      screenMesh.position.set(4, 3.15, -2.47);
      g.add(screenMesh);

      this.scene.add(g);
      this.drawStageScreen(null, 0);
    }

    // ===== 3D 정면 무대 시상대 (1위 금 · 2위 은 · 3위 동) =====
    buildPodium() {
      const THREE = global.THREE;
      const g = new THREE.Group();
      g.visible = false;

      const makeNumTex = (num, bg, fg) => {
        const c = document.createElement('canvas');
        c.width = 128;
        c.height = 128;
        const ctx = c.getContext('2d');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(64, 64, 54, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 8;
        ctx.strokeStyle = '#FFFFFF';
        ctx.stroke();
        ctx.fillStyle = fg;
        ctx.font = 'bold 72px "Malgun Gothic", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(num), 64, 68);
        const tex = new THREE.CanvasTexture(c);
        if (THREE.sRGBEncoding != null) tex.encoding = THREE.sRGBEncoding;
        return tex;
      };

      const steps = [
        { rank: 1, x: 4.0,  h: 1.02, col: 0xf5b622, badgeBg: '#E69B00', fg: '#FFFFFF' },
        { rank: 2, x: 2.72, h: 0.72, col: 0xb8c7d9, badgeBg: '#6B7E96', fg: '#FFFFFF' },
        { rank: 3, x: 5.28, h: 0.50, col: 0xd9864e, badgeBg: '#A65B2B', fg: '#FFFFFF' },
      ];
      const topCapMat = srgbMat(THREE, { color: 0xffffff, roughness: 0.35, metalness: 0.05 });

      steps.forEach(st => {
        const mat = srgbMat(THREE, { color: st.col, roughness: 0.30, metalness: 0.25 });
        const box = new THREE.Mesh(makeBevelBoxGeo(THREE, 1.12, st.h, 1.04, 0.14, 0.05), mat);
        box.position.set(st.x, 0.68 + st.h / 2, -1.72);
        box.castShadow = true;
        box.receiveShadow = true;
        g.add(box);

        const cap = new THREE.Mesh(makeBevelBoxGeo(THREE, 1.18, 0.09, 1.10, 0.14, 0.025), topCapMat);
        cap.position.set(st.x, 0.68 + st.h + 0.03, -1.72);
        g.add(cap);

        const emblem = new THREE.Mesh(
          new THREE.PlaneGeometry(0.46, 0.46),
          new THREE.MeshBasicMaterial({ map: makeNumTex(st.rank, st.badgeBg, st.fg), transparent: true })
        );
        emblem.position.set(st.x, 0.68 + st.h * 0.54, -1.18);
        g.add(emblem);
      });

      this.podiumGroup = g;
      this.scene.add(g);
    }

    drawStageScreen(state, remainSec) {
      if (!this.screenCanvas) return;
      const g = this.screenCanvas.getContext('2d');
      const W = 1280;
      const H = 640;

      if (state && state.status === 'reveal') {
        const bg = g.createLinearGradient(0, 0, 0, H);
        bg.addColorStop(0, '#FFE47A');
        bg.addColorStop(1, '#F9C449');
        g.fillStyle = bg;
      } else {
        const bg = g.createLinearGradient(0, 0, 0, H);
        bg.addColorStop(0, '#F5FBFF');
        bg.addColorStop(1, '#DCEFFD');
        g.fillStyle = bg;
      }
      g.fillRect(0, 0, W, H);

      g.strokeStyle = '#FFFFFF';
      g.lineWidth = 14;
      g.strokeRect(14, 14, W - 28, H - 28);
      g.textBaseline = 'middle';

      if (!state || state.status === 'lobby') {
        g.fillStyle = '#2E86DE';
        this.roundRect(g, 420, 44, 440, 62, 31, true, false);
        g.fillStyle = '#FFFFFF';
        g.font = 'bold 32px "Malgun Gothic", sans-serif';
        g.textAlign = 'center';
        g.fillText(state ? `입장 ${state.totalPlayers}명 · 연습 중!` : '구름 위 하늘 경기장', W / 2, 76);

        g.fillStyle = '#1E3246';
        g.font = 'bold 74px "Malgun Gothic", sans-serif';
        g.fillText('살아남아라 상식퀴즈!', W / 2, 235);

        g.fillStyle = '#4B6584';
        g.font = 'bold 36px "Malgun Gothic", sans-serif';
        g.fillText('정답 색깔 발판으로 달려가세요! (1칸 1명 · 3초 밀어내기)', W / 2, 345);

        const labels = [['빨강', '#EB4D45'], ['노랑', '#F7C32E'], ['초록', '#35C26B'], ['파랑', '#3595EB']];
        labels.forEach(([txt, col], i) => {
          const bx = 175 + i * 240;
          g.fillStyle = col;
          this.roundRect(g, bx, 455, 210, 92, 46, true, true, '#FFFFFF', 6);
          g.fillStyle = col === '#F7C32E' ? '#253B52' : '#FFFFFF';
          g.font = 'bold 38px "Malgun Gothic", sans-serif';
          g.fillText(txt, bx + 105, 502);
        });
      } else if (state.status === 'finished') {
        g.textAlign = 'center';
        g.fillStyle = '#E55039';
        g.font = 'bold 58px "Malgun Gothic", sans-serif';
        g.fillText('★ 최종 우승을 축하합니다! ★', W / 2, 185);

        const names = (state.winners || []).map(w => w.name).join(', ') || '모두 수고했어요!';
        g.fillStyle = '#1E3246';
        g.font = 'bold 80px "Malgun Gothic", sans-serif';
        g.fillText(names.slice(0, 22), W / 2, 340);

        g.fillStyle = '#4B6584';
        g.font = 'bold 38px "Malgun Gothic", sans-serif';
        g.fillText(`총 ${state.round}라운드 완료 · 참여 ${state.totalPlayers}명`, W / 2, 485);
      } else if (state.question) {
        const q = state.question;
        if (state.status === 'reveal') {
          g.textAlign = 'center';
          g.fillStyle = '#FFFFFF';
          g.font = 'bold 42px "Malgun Gothic", sans-serif';
          g.fillText('★  ★  ★', W / 2, 86);

          g.fillStyle = '#6B3E00';
          g.font = 'bold 72px "Malgun Gothic", sans-serif';
          g.fillText('정답 공개!', W / 2, 178);

          const cInfo = TILE_HEX[state.correctColor] || TILE_HEX.blue;
          const ansText = q.type === 'ox'
            ? (q.answer === 0 ? 'O — 파랑 발판!' : 'X — 빨강 발판!')
            : `${cInfo.name} — ${q.choices[q.answer]}!`;
          g.fillStyle = cInfo.css;
          this.roundRect(g, 130, 255, W - 260, 135, 66, true, true, '#FFFFFF', 8);
          g.fillStyle = state.correctColor === 'yellow' ? '#253B52' : '#FFFFFF';
          g.font = 'bold 62px "Malgun Gothic", sans-serif';
          g.fillText(ansText, W / 2, 324);

          if (q.explain) {
            g.fillStyle = '#4A2C00';
            g.font = 'bold 34px "Malgun Gothic", sans-serif';
            this.drawWrappedText(g, q.explain, W / 2, 495, W - 140, 44, 2);
          }
        } else {
          g.fillStyle = '#FFFFFF';
          this.roundRect(g, 56, 44, 960, 180, 32, true, true, '#B6D9F2', 5);

          g.fillStyle = '#2E86DE';
          g.font = 'bold 30px "Malgun Gothic", sans-serif';
          g.textAlign = 'left';
          g.fillText(`Q${state.round} / ${state.totalRounds} · ${q.category}  (정답 발판 ${state.correctTileCount}칸)`, 92, 88);

          g.fillStyle = '#1E3246';
          g.font = 'bold 46px "Malgun Gothic", sans-serif';
          this.drawWrappedTextLeft(g, q.text, 92, 152, 895, 52, 2);

          const tx = 1135;
          const ty = 134;
          const isUrgent = state.status === 'lock' || (!state.paused && remainSec <= 3);
          g.fillStyle = isUrgent ? '#E55039' : '#253B52';
          g.beginPath();
          g.arc(tx, ty, 84, 0, Math.PI * 2);
          g.fill();
          g.lineWidth = 8;
          g.strokeStyle = '#FFFFFF';
          g.stroke();

          g.fillStyle = '#FFFFFF';
          g.textAlign = 'center';
          g.font = 'bold 64px "Malgun Gothic", sans-serif';
          const tLabel = state.status === 'lock'
            ? '잠금'
            : state.paused
              ? '멈춤'
              : String(remainSec).padStart(2, '0');
          g.fillText(tLabel, tx, ty + 3);

          if (q.type === 'ox') {
            g.fillStyle = '#3595EB';
            this.roundRect(g, 90, 290, 510, 250, 44, true, true, '#FFFFFF', 8);
            g.fillStyle = '#FFFFFF';
            g.font = 'bold 104px "Malgun Gothic", sans-serif';
            g.fillText('O (파랑)', 345, 418);

            g.fillStyle = '#EB4D45';
            this.roundRect(g, 680, 290, 510, 250, 44, true, true, '#FFFFFF', 8);
            g.fillStyle = '#FFFFFF';
            g.fillText('X (빨강)', 935, 418);
          } else if (q.choices) {
            const cols = ['#EB4D45', '#F7C32E', '#35C26B', '#3595EB'];
            const names = ['빨강', '노랑', '초록', '파랑'];
            q.choices.forEach((ch, idx) => {
              const col = idx % 2;
              const row = Math.floor(idx / 2);
              const bx = 70 + col * 585;
              const by = 278 + row * 160;
              g.fillStyle = cols[idx];
              this.roundRect(g, bx, by, 555, 130, 64, true, true, '#FFFFFF', 8);
              g.fillStyle = idx === 1 ? '#253B52' : '#FFFFFF';
              g.font = 'bold 44px "Malgun Gothic", sans-serif';
              g.textAlign = 'center';
              g.fillText(`${names[idx]} · ${ch}`, bx + 277, by + 67);
            });
          }
        }
      }
      this.screenTex.needsUpdate = true;
    }

    roundRect(ctx, x, y, w, h, r, fill, stroke, strokeCol, lw) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
      if (fill) ctx.fill();
      if (stroke) {
        ctx.strokeStyle = strokeCol || '#253B52';
        ctx.lineWidth = lw || 4;
        ctx.stroke();
      }
    }

    drawWrappedText(ctx, text, cx, y, maxW, lineH, maxLines) {
      const words = String(text || '').split(' ');
      const lines = [];
      let cur = '';
      for (const word of words) {
        const test = cur ? cur + ' ' + word : word;
        if (ctx.measureText(test).width > maxW && cur && lines.length < maxLines - 1) {
          lines.push(cur);
          cur = word;
        } else {
          cur = test;
        }
      }
      if (cur) lines.push(cur);
      const startY = y - ((lines.length - 1) * lineH) / 2;
      lines.forEach((ln, i) => ctx.fillText(ln, cx, startY + i * lineH, maxW));
    }

    drawWrappedTextLeft(ctx, text, x, y, maxW, lineH, maxLines) {
      const words = String(text || '').split(' ');
      const lines = [];
      let cur = '';
      for (const word of words) {
        const test = cur ? cur + ' ' + word : word;
        if (ctx.measureText(test).width > maxW && cur && lines.length < maxLines - 1) {
          lines.push(cur);
          cur = word;
        } else {
          cur = test;
        }
      }
      if (cur) lines.push(cur);
      const startY = lines.length === 1 ? y : y - lineH * 0.35;
      lines.forEach((ln, i) => ctx.fillText(ln, x, startY + i * lineH, maxW));
    }

    // ===== 탱글하고 매끈한 64칸 쿠션형 입체 발판 =====
    buildTiles() {
      const THREE = global.THREE;
      this.tiles = [];

      const tileShape = makeRoundedRectShape(THREE, 0.74, 0.74, 0.14);
      const topGeo = new THREE.ExtrudeGeometry(tileShape, {
        depth: 0.15,
        bevelEnabled: true,
        bevelThickness: 0.065,
        bevelSize: 0.065,
        bevelSegments: 4,
        curveSegments: 10,
      });
      topGeo.rotateX(Math.PI / 2);

      // UV 정규화(0~1)해 탱글한 쿠션 텍스처가 타일 윗면에 딱 맞게 매핑
      const pos = topGeo.attributes.position;
      const uv = topGeo.attributes.uv;
      for (let k = 0; k < pos.count; k++) {
        uv.setXY(k, pos.getX(k) / 0.88 + 0.5, pos.getZ(k) / 0.88 + 0.5);
      }
      uv.needsUpdate = true;

      const baseShape = makeRoundedRectShape(THREE, 0.86, 0.86, 0.15);
      const baseGeo = new THREE.ExtrudeGeometry(baseShape, {
        depth: 0.18,
        bevelEnabled: true,
        bevelThickness: 0.035,
        bevelSize: 0.035,
        bevelSegments: 2,
        curveSegments: 8,
      });
      baseGeo.rotateX(Math.PI / 2);

      const cushionWhite = srgbMat(THREE, { color: 0xf9f3e6, roughness: 0.48, metalness: 0.03 });
      const initCols = ['red', 'yellow', 'green', 'blue'];

      for (let i = 0; i < 64; i++) {
        const c = i % 8;
        const r = Math.floor(i / 8);
        const initColor = initCols[(r + c) % 4];
        const grp = new THREE.Group();
        grp.position.set(c + 0.5, 0, r + 0.5);

        const baseMesh = new THREE.Mesh(baseGeo, cushionWhite);
        baseMesh.position.y = -0.14;
        baseMesh.receiveShadow = true;

        const topMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: this.tileTextures[initColor],
          roughness: 0.34,
          metalness: 0.04,
          envMapIntensity: 0.38,
          emissive: 0x000000,
          emissiveIntensity: 0,
        });
        const topMesh = new THREE.Mesh(topGeo, topMat);
        topMesh.position.y = 0.025;
        topMesh.receiveShadow = true;
        topMesh.castShadow = true;

        grp.add(baseMesh);
        grp.add(topMesh);
        this.scene.add(grp);

        this.tiles.push({
          idx: i,
          baseX: c + 0.5,
          baseZ: r + 0.5,
          group: grp,
          topMat,
          color: initColor,
          falling: false,
          fallDelay: 0,
          fallVy: 0,
          rotVx: 0,
          rotVz: 0,
          glowing: false,
        });
      }
    }

    // ===== 푹신한 구름 바다 (고해상도 3D 뭉게구름 + 부드러운 안개 구름 스프라이트) + 동화 공중 섬 =====
    buildCloudsAndIslands() {
      const THREE = global.THREE;
      const cloudMat = srgbMat(THREE, { color: 0xffffff, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.18 });
      const softCloudMat = srgbMat(THREE, { color: 0xdceeff, roughness: 0.95, metalness: 0.0, envMapIntensity: 0.15 });
      const puffGeo = new THREE.SphereGeometry(1, 18, 14);

      const addFluffyCloud = (x, y, z, scale, mat, idx) => {
        const cg = new THREE.Group();
        const puffs = [
          [0, 0.08, 0, 1.42],
          [-1.18, -0.18, 0.14, 1.06],
          [1.24, -0.16, -0.08, 1.12],
          [0.48, 0.44, 0.24, 0.96],
          [-0.56, 0.36, -0.22, 0.92],
          [-1.85, -0.35, -0.1, 0.78],
          [1.92, -0.32, 0.15, 0.80],
          [0.05, -0.26, 0.65, 0.95],
          [-0.1, -0.25, -0.62, 0.90],
        ];
        puffs.forEach(([px, py, pz, pr]) => {
          const m = new THREE.Mesh(puffGeo, mat);
          m.scale.set(pr * scale * 1.15, pr * scale * 0.78, pr * scale * 0.98);
          m.position.set(px * scale, py * scale, pz * scale);
          cg.add(m);
        });
        cg.position.set(x, y, z);
        this.scene.add(cg);
        this.clouds.push({ group: cg, baseX: x, baseY: y, speed: 0.18 + (idx % 5) * 0.05, phase: idx * 0.9 });
      };

      const ringClouds = [
        [-6.8, -2.0, 2.2, 1.45], [-8.4, -1.0, 8.2, 1.65], [-5.4, -2.6, 12.2, 1.55],
        [14.8, -2.0, 2.2, 1.45], [16.4, -1.0, 8.2, 1.65], [13.4, -2.6, 12.2, 1.55],
        [-7.8, -1.2, -5.0, 1.75], [15.8, -1.2, -5.0, 1.75],
        [4.0, -4.4, 13.8, 1.9], [-0.8, -3.9, 13.0, 1.6], [8.8, -3.9, 13.0, 1.6],
        [-13.0, 2.0, -10.0, 2.1], [21.0, 2.2, -10.0, 2.1],
        [-3.5, 3.0, -14.5, 1.95], [11.5, 2.8, -14.5, 1.95], [4.0, 2.0, -17.5, 2.3],
        // 경기장 아래 푹신한 구름 바닥
        [1.0, -7.4, 2.0, 2.5], [7.0, -7.6, 2.5, 2.6], [4.0, -7.2, 7.2, 2.7],
        [-2.8, -6.6, 6.2, 2.2], [10.8, -6.6, 6.2, 2.2], [4.0, -7.8, -3.8, 2.5],
      ];
      ringClouds.forEach(([x, y, z, sc], i) => {
        addFluffyCloud(x, y, z, sc, i % 3 === 0 ? softCloudMat : cloudMat, i);
      });

      // 원경 소프트 구름 스프라이트 (대기감 & 몽글몽글 깊이감)
      const spSpots = [
        [-15, 5.5, -16, 12], [23, 5.8, -16, 12], [4, 7.5, -24, 16],
        [-11, -3.0, 10, 11], [19, -3.0, 10, 11],
      ];
      spSpots.forEach(([x, y, z, sc]) => {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.cloudSpriteTex, transparent: true, opacity: 0.72, depthWrite: false }));
        sp.position.set(x, y, z);
        sp.scale.set(sc, sc * 0.62, 1);
        this.scene.add(sp);
      });

      // 자연스러운 동화풍 공중 섬 2개 (부드러운 라운드 암석 + 3단 둥근 수관 나무)
      const rockPts = [
        new THREE.Vector2(0.0, -2.5),
        new THREE.Vector2(0.65, -2.1),
        new THREE.Vector2(1.45, -1.2),
        new THREE.Vector2(2.05, -0.35),
        new THREE.Vector2(2.15, 0.0),
        new THREE.Vector2(0.0, 0.0),
      ];
      const rockGeo = new THREE.LatheGeometry(rockPts, 14);
      const rockMat = srgbMat(THREE, { color: 0x8a5b38, roughness: 0.88, envMapIntensity: 0.25 });
      const grassMat = srgbMat(THREE, { color: 0x2ba844, roughness: 0.68, envMapIntensity: 0.3 });
      const trunkMat = srgbMat(THREE, { color: 0x6b3e22, roughness: 0.85, envMapIntensity: 0.2 });
      const leafMat = srgbMat(THREE, { color: 0x198236, roughness: 0.65, envMapIntensity: 0.28 });

      [[-11.2, 2.5, -5.2], [19.2, 2.7, -4.6]].forEach(([ix, iy, iz], idx) => {
        const isl = new THREE.Group();
        const rock = new THREE.Mesh(rockGeo, rockMat);
        const grass = new THREE.Mesh(new THREE.SphereGeometry(2.2, 16, 10), grassMat);
        grass.scale.set(1, 0.24, 1);
        grass.position.y = 0.05;

        const tx = idx === 0 ? -0.45 : 0.45;
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 1.1, 10), trunkMat);
        trunk.position.set(tx, 0.72, 0);
        const c1 = new THREE.Mesh(new THREE.SphereGeometry(0.75, 14, 12), leafMat);
        c1.position.set(tx, 1.48, 0);
        const c2 = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 12), leafMat);
        c2.position.set(tx + 0.42, 1.28, 0.22);
        const c3 = new THREE.Mesh(new THREE.SphereGeometry(0.52, 14, 12), leafMat);
        c3.position.set(tx - 0.40, 1.32, -0.18);

        isl.add(rock, grass, trunk, c1, c2, c3);
        isl.position.set(ix, iy, iz);
        this.scene.add(isl);
        this.clouds.push({ group: isl, baseX: ix, baseY: iy, speed: 0.30, phase: idx * 2.5 });
      });
    }

    // ===== 시안 B 정교한 3D 각진 로봇 피규어 (3톤 아머 · 관절 · 부츠 · 등 뒤 파워팩) =====
    createRobotMesh(player) {
      const THREE = global.THREE;
      const pal = ROBOT_PALETTES[player.color] || ROBOT_PALETTES.cobalt;
      const mainMat = srgbMat(THREE, { color: pal.main, roughness: 0.36, metalness: 0.12, envMapIntensity: 0.42 });
      const subMat = srgbMat(THREE, { color: pal.sub, roughness: 0.32, metalness: 0.16, envMapIntensity: 0.45 });
      const jointMat = srgbMat(THREE, { color: pal.dark, roughness: 0.50, metalness: 0.22, envMapIntensity: 0.38 });
      const glowMat = new THREE.MeshBasicMaterial({ color: 0x7ef5d8 });

      const G = this.rGeo;
      const root = new THREE.Group();

      // 발밑 소프트 접촉 그림자
      const shadowDisc = new THREE.Mesh(
        new THREE.PlaneGeometry(0.78, 0.78),
        new THREE.MeshBasicMaterial({ map: this.contactShadowTex, transparent: true, depthWrite: false })
      );
      shadowDisc.rotation.x = -Math.PI / 2;
      shadowDisc.position.y = 0.04;
      root.add(shadowDisc);

      const bodyGrp = new THREE.Group();
      root.add(bodyGrp);

      // 다리 (좌·우: 허벅지 + 무릎 관절 + 둥근 로봇 부츠)
      const makeLeg = (sx) => {
        const leg = new THREE.Group();
        leg.position.set(sx * 0.13, 0.30, 0);
        const th = new THREE.Mesh(G.thigh, mainMat);
        th.position.y = -0.06;
        th.castShadow = true;
        const kn = new THREE.Mesh(G.knee, jointMat);
        kn.position.set(0, -0.15, 0.02);
        const bt = new THREE.Mesh(G.boot, subMat);
        bt.position.set(0, -0.23, 0.035);
        bt.castShadow = true;
        leg.add(th, kn, bt);
        return leg;
      };
      const leftLeg = makeLeg(-1);
      const rightLeg = makeLeg(1);
      bodyGrp.add(leftLeg, rightLeg);

      // 허리 벨트 + 갑옷 몸통 + 가슴 플레이트 + 등 뒤 파워팩!
      const waist = new THREE.Mesh(G.waist, jointMat);
      waist.position.y = 0.34;
      const torso = new THREE.Mesh(G.torso, mainMat);
      torso.position.y = 0.54;
      torso.castShadow = true;
      const chest = new THREE.Mesh(G.chestPlate, subMat);
      chest.position.set(0, 0.55, 0.165);
      const neck = new THREE.Mesh(G.neck, jointMat);
      neck.position.y = 0.74;

      // 등 뒤 미니 파워팩 (학생 시점에서 뒷모습도 퀄리티 최고!)
      const pack = new THREE.Group();
      pack.position.set(0, 0.55, -0.20);
      const pBody = new THREE.Mesh(G.packBody, jointMat);
      pBody.castShadow = true;
      const pBar1 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.035, 0.03), glowMat);
      pBar1.position.set(0, 0.055, -0.075);
      const pBar2 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.035, 0.03), glowMat);
      pBar2.position.set(0, -0.015, -0.075);
      const nzL = new THREE.Mesh(G.packNozzle, subMat);
      nzL.position.set(-0.085, -0.15, 0);
      const nzR = new THREE.Mesh(G.packNozzle, subMat);
      nzR.position.set(0.085, -0.15, 0);
      pack.add(pBody, pBar1, pBar2, nzL, nzR);

      bodyGrp.add(waist, torso, chest, neck, pack);

      // 팔 (좌·우: 어깨 패드 + 상박 + 하박 + 둥근 손)
      const makeArm = (sx) => {
        const arm = new THREE.Group();
        arm.position.set(sx * 0.29, 0.64, 0);
        const sh = new THREE.Mesh(G.shoulder, subMat);
        sh.castShadow = true;
        const ua = new THREE.Mesh(G.upperArm, mainMat);
        ua.position.y = -0.11;
        ua.castShadow = true;
        const el = new THREE.Mesh(G.hand, jointMat);
        el.scale.set(0.85, 0.85, 0.85);
        el.position.y = -0.19;
        const fa = new THREE.Mesh(G.foreArm, mainMat);
        fa.position.y = -0.25;
        const hd = new THREE.Mesh(G.hand, jointMat);
        hd.position.y = -0.33;
        arm.add(sh, ua, el, fa, hd);
        return arm;
      };
      const leftArm = makeArm(-1);
      const rightArm = makeArm(1);
      bodyGrp.add(leftArm, rightArm);

      // 머리 (챔퍼드 헬멧 + 상단 캡 + 2단 헤드폰 귀 + 고글 바이저 + 장식)
      const head = new THREE.Group();
      head.position.y = 0.96;
      const headShell = new THREE.Mesh(G.headShell, mainMat);
      headShell.castShadow = true;
      const headCap = new THREE.Mesh(G.headCap, subMat);
      headCap.position.y = 0.21;

      const earL = new THREE.Mesh(G.earOuter, subMat);
      earL.rotation.z = Math.PI / 2;
      earL.position.set(-0.29, 0, 0);
      const earLi = new THREE.Mesh(G.earInner, jointMat);
      earLi.rotation.z = Math.PI / 2;
      earLi.position.set(-0.30, 0, 0);
      const earR = new THREE.Mesh(G.earOuter, subMat);
      earR.rotation.z = Math.PI / 2;
      earR.position.set(0.29, 0, 0);
      const earRi = new THREE.Mesh(G.earInner, jointMat);
      earRi.rotation.z = Math.PI / 2;
      earRi.position.set(0.30, 0, 0);

      const vFrame = new THREE.Mesh(G.visorFrame, jointMat);
      vFrame.position.set(0, 0.0, 0.22);
      const visorMat = new THREE.MeshBasicMaterial({ map: this.faceTextures.normal });
      const visor = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 0.17), visorMat);
      visor.position.set(0, 0.0, 0.265);

      const hatGrp = this.createHat(player.hat, subMat, jointMat);
      hatGrp.position.y = 0.24;

      head.add(headShell, headCap, earL, earLi, earR, earRi, vFrame, visor, hatGrp);
      bodyGrp.add(head);

      // 내 캐릭터 발밑 링
      let selfRing = null;
      if (this.myId && player.id === this.myId) {
        selfRing = new THREE.Mesh(
          new THREE.RingGeometry(0.38, 0.49, 28),
          new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
        );
        selfRing.rotation.x = -Math.PI / 2;
        selfRing.position.y = 0.06;
        root.add(selfRing);
      }

      const labelSprite = this.createNameSprite(player.name, this.myId === player.id);
      labelSprite.position.set(0, 1.62, 0);
      root.add(labelSprite);

      this.scene.add(root);
      return { root, bodyGrp, shadowDisc, leftLeg, rightLeg, leftArm, rightArm, visorMat, selfRing, labelSprite };
    }

    createHat(hatKey, subMat, darkMat) {
      const THREE = global.THREE;
      const g = new THREE.Group();
      if (hatKey === 'crown') {
        const gold = srgbMat(THREE, { color: 0xf5b622, roughness: 0.28, metalness: 0.32 });
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.11, 14), gold);
        base.position.y = 0.06;
        g.add(base);
        for (let i = 0; i < 5; i++) {
          const a = (i * Math.PI * 2) / 5;
          const sp = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.12, 8), gold);
          sp.position.set(Math.cos(a) * 0.12, 0.16, Math.sin(a) * 0.12);
          const tip = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), gold);
          tip.position.set(Math.cos(a) * 0.12, 0.22, Math.sin(a) * 0.12);
          g.add(sp, tip);
        }
      } else if (hatKey === 'flag') {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.30, 8), darkMat);
        pole.position.y = 0.15;
        const cloth = new THREE.Mesh(
          makeBevelBoxGeo(THREE, 0.22, 0.13, 0.03, 0.02, 0.008),
          srgbMat(THREE, { color: 0xe2322b, roughness: 0.4 })
        );
        cloth.position.set(0.12, 0.23, 0);
        g.add(pole, cloth);
      } else if (hatKey === 'sprout') {
        const green = srgbMat(THREE, { color: 0x22ae55, roughness: 0.38 });
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.16, 8), green);
        stem.position.y = 0.08;
        const l1 = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), green);
        l1.scale.set(1.4, 0.45, 0.75);
        l1.rotation.z = 0.35;
        l1.position.set(-0.095, 0.17, 0);
        const l2 = l1.clone();
        l2.rotation.z = -0.35;
        l2.position.set(0.095, 0.17, 0);
        g.add(stem, l1, l2);
      } else if (hatKey === 'bolt') {
        const yel = srgbMat(THREE, { color: 0xf5b311, roughness: 0.28, metalness: 0.2 });
        const b1 = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.26, 6), yel);
        b1.position.y = 0.15;
        g.add(b1);
      } else if (hatKey === 'star') {
        const yel = srgbMat(THREE, { color: 0xf5b622, roughness: 0.28, metalness: 0.25 });
        const geo = new THREE.ExtrudeGeometry(makeStarShape(THREE, 0.15, 0.075), { depth: 0.05, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 });
        geo.center();
        const st = new THREE.Mesh(geo, yel);
        st.position.y = 0.16;
        g.add(st);
      } else {
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.032, 0.17, 10), subMat);
        stem.position.y = 0.085;
        const tip = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 12), subMat);
        tip.position.y = 0.20;
        g.add(stem, tip);
      }
      return g;
    }

    createNameSprite(name, isMe) {
      const THREE = global.THREE;
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 68;
      const g = c.getContext('2d');
      g.fillStyle = isMe ? '#2E86DE' : 'rgba(30, 48, 70, 0.9)';
      this.roundRect(g, 16, 10, 224, 48, 22, true, true, '#FFFFFF', 4);
      g.fillStyle = '#FFFFFF';
      g.font = 'bold 28px "Malgun Gothic", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const label = isMe ? `★ ${name}` : name;
      g.fillText(label.slice(0, 10), 128, 35);

      const tex = new THREE.CanvasTexture(c);
      if (THREE.sRGBEncoding != null) tex.encoding = THREE.sRGBEncoding;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
      sp.scale.set(1.28, 0.35, 1);
      return sp;
    }

    // ===== 상태 동기화 =====
    syncState(state) {
      this.state = state;
      if (!state) return;

      const boardKey = `${state.status}:${state.round}:${(state.board || []).join(',')}`;
      if (boardKey !== this.lastBoardKey) {
        this.lastBoardKey = boardKey;
        const isReveal = state.status === 'reveal';
        for (let i = 0; i < 64; i++) {
          const col = (state.board && state.board[i]) || 'blue';
          const t = this.tiles[i];
          if (!t) continue;
          t.color = col;
          if (!this.fallback2d) {
            t.topMat.map = this.tileTextures[col] || this.tileTextures.blue;
            t.topMat.needsUpdate = true;
            t.topMat.emissive.setHex(0x000000);
            t.topMat.emissiveIntensity = 0;
          }
          if (isReveal) {
            if (col !== state.correctColor) {
              t.falling = true;
              t.fallDelay = Math.random() * 0.25;
              t.fallVy = 0;
              t.rotVx = (Math.random() - 0.5) * 4.5;
              t.rotVz = (Math.random() - 0.5) * 4.5;
              t.glowing = false;
            } else {
              t.falling = false;
              t.glowing = true;
              if (!this.fallback2d) {
                t.topMat.emissive.setHex(0xffd54f);
                t.topMat.emissiveIntensity = 0.38;
                t.group.position.set(t.baseX, 0.14, t.baseZ);
                t.group.rotation.set(0, 0, 0);
              }
            }
          } else {
            t.falling = false;
            t.glowing = false;
            t.fallVy = 0;
            if (!this.fallback2d) {
              t.group.position.set(t.baseX, 0, t.baseZ);
              t.group.rotation.set(0, 0, 0);
            }
          }
        }
        if (isReveal && !this.fallback2d) {
          this.spawnConfetti();
        }
      }

      const aliveIds = new Set();
      const isFinished = state.status === 'finished';
      if (this.podiumGroup) this.podiumGroup.visible = isFinished;

      // 시상대 1·2·3위 매핑 (rank -> { x, y, z })
      const podiumSpots = new Map();
      if (isFinished && Array.isArray(state.rankings)) {
        const coords = [
          { x: 4.0,  y: 1.78, z: -1.72 }, // 1위 (중앙)
          { x: 2.72, y: 1.48, z: -1.72 }, // 2위 (왼쪽)
          { x: 5.28, y: 1.26, z: -1.72 }, // 3위 (오른쪽)
        ];
        state.rankings.slice(0, 3).forEach((r, idx) => {
          podiumSpots.set(r.id, coords[idx]);
        });
        if (!this.fallback2d) this.spawnConfetti();
      }

      for (const p of state.players || []) {
        aliveIds.add(p.id);
        let rec = this.players.get(p.id);
        if (!rec) {
          const parts = this.fallback2d ? null : this.createRobotMesh(p);
          rec = {
            id: p.id,
            name: p.name,
            color: p.color,
            hat: p.hat,
            parts,
            curX: p.x,
            curZ: p.z,
            targetX: p.x,
            targetZ: p.z,
            facing: p.facing || Math.PI,
            alive: p.alive,
            expr: p.expr || 'normal',
            moving: !!p.moving,
            falling: false,
            fallY: 0,
            fallVy: 0,
            podiumY: null,
            walkPhase: Math.random() * 6,
          };
          this.players.set(p.id, rec);
        } else {
          rec.targetX = p.x;
          rec.targetZ = p.z;
          rec.facing = p.facing != null ? p.facing : rec.facing;
          rec.expr = p.expr || 'normal';
          rec.moving = !!p.moving;
          rec.alive = p.alive;
        }

        const spot = podiumSpots.get(p.id);
        if (isFinished && spot) {
          rec.falling = false;
          rec.fallY = 0;
          rec.fallVy = 0;
          rec.alive = true;
          rec.expr = 'happy';
          rec.curX = spot.x;
          rec.curZ = spot.z;
          rec.targetX = spot.x;
          rec.targetZ = spot.z;
          rec.facing = 0; // 정면(카메라 쪽)을 바라보며 만세!
          rec.podiumY = spot.y;
          if (rec.parts) {
            rec.parts.root.visible = true;
            rec.parts.shadowDisc.visible = true;
            rec.parts.bodyGrp.rotation.set(0, 0, 0);
          }
        } else if (isFinished) {
          rec.podiumY = null;
          rec.falling = false;
          if (rec.parts) rec.parts.root.visible = false;
        } else if (state.status === 'reveal' && p.expr === 'fall') {
          rec.podiumY = null;
          if (!rec.falling) {
            rec.falling = true;
            rec.fallY = 0;
            rec.fallVy = 1.6;
          }
        } else if (p.alive) {
          rec.podiumY = null;
          rec.falling = false;
          rec.fallY = 0;
          rec.fallVy = 0;
          if (rec.parts) {
            rec.parts.root.visible = true;
            rec.parts.shadowDisc.visible = true;
            rec.parts.bodyGrp.rotation.set(0, 0, 0);
          }
        } else if (!rec.falling && rec.parts) {
          rec.podiumY = null;
          rec.parts.root.visible = false;
        }
      }

      for (const [id, rec] of this.players) {
        if (!aliveIds.has(id)) {
          if (rec.parts && this.scene) this.scene.remove(rec.parts.root);
          this.players.delete(id);
        }
      }

      this.updateScreenIfNeeded();
    }

    syncPositions(list) {
      if (!Array.isArray(list)) return;
      for (const item of list) {
        const [id, x, z, facing, alive, expr, moving] = item;
        const rec = this.players.get(id);
        if (!rec) continue;
        rec.targetX = x;
        rec.targetZ = z;
        rec.facing = facing;
        rec.alive = !!alive;
        rec.expr = expr || 'normal';
        rec.moving = !!moving;
      }
    }

    triggerPushEffect(x, z, hit) {
      if (this.fallback2d) return;
      const THREE = global.THREE;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.16, 0.34, 20),
        new THREE.MeshBasicMaterial({ color: hit ? 0xffd166 : 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.95 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, 0.5, z);
      this.scene.add(ring);
      this.effects.push({ mesh: ring, age: 0, maxAge: 0.38 });
    }

    spawnConfetti() {
      const THREE = global.THREE;
      const cols = [0xeb4d45, 0xf7c32e, 0x35c26b, 0x3595eb, 0xff8fab, 0xffffff];
      for (let i = 0; i < 56; i++) {
        const m = new THREE.Mesh(
          new THREE.BoxGeometry(0.16, 0.16, 0.03),
          new THREE.MeshBasicMaterial({ color: cols[i % cols.length] })
        );
        const side = i % 2 === 0 ? 0.1 : 7.9;
        m.position.set(side, 1.85, -1.5);
        this.scene.add(m);
        this.confetti.push({
          mesh: m,
          vx: (side < 4 ? 1 : -1) * (1.6 + Math.random() * 4.2),
          vy: 4.0 + Math.random() * 3.8,
          vz: 1.2 + Math.random() * 5.2,
          age: 0,
        });
      }
    }

    updateScreenIfNeeded() {
      if (this.fallback2d || !this.state) return;
      const rem = this.state.status === 'running'
        ? (this.state.paused
            ? Math.ceil((this.state.pauseRemainMs || 0) / 1000)
            : Math.max(0, Math.ceil((this.state.phaseEndsAt - Date.now()) / 1000)))
        : 0;
      const key = `${this.state.status}:${this.state.round}:${rem}:${this.state.paused}:${this.state.totalPlayers}`;
      if (key !== this.lastScreenKey) {
        this.lastScreenKey = key;
        this.drawStageScreen(this.state, rem);
      }
    }

    // ===== 메인 렌더 루프 =====
    startLoop() {
      let prev = performance.now();
      const step = (now) => {
        if (this.disposed) return;
        this.rafId = requestAnimationFrame(step);
        const dt = Math.min(0.05, (now - prev) / 1000);
        prev = now;
        const tSec = now / 1000;

        if (this.fallback2d) {
          this.render2D(dt);
          return;
        }
        this.updateThree(dt, tSec);
        this.renderer.render(this.scene, this.camera);
      };
      this.rafId = requestAnimationFrame(step);
    }

    updateThree(dt, tSec) {
      const THREE = global.THREE;
      this.updateScreenIfNeeded();

      if (this.stageStar) this.stageStar.rotation.y = Math.sin(tSec * 1.6) * 0.35;

      for (const cl of this.clouds) {
        cl.group.position.x = cl.baseX + Math.sin(tSec * cl.speed + cl.phase) * 0.72;
        cl.group.position.y = cl.baseY + Math.cos(tSec * cl.speed * 0.8 + cl.phase) * 0.20;
      }

      for (const bl of this.balloons) {
        bl.group.position.y = bl.baseY + Math.sin(tSec * 2.0 + bl.phase) * 0.14;
        bl.group.rotation.z = Math.sin(tSec * 1.5 + bl.phase) * 0.08;
      }

      for (let i = 0; i < this.thrusters.length; i++) {
        const sc = 0.85 + Math.sin(tSec * 18 + i * 1.5) * 0.18;
        this.thrusters[i].scale.set(1, sc, 1);
      }

      for (const dr of this.drones) {
        dr.group.position.y = dr.baseY + Math.sin(tSec * 2.2 + dr.phase) * 0.20;
      }

      const isUrgent = this.state && (
        this.state.status === 'lock' ||
        (this.state.status === 'running' && !this.state.paused && this.state.phaseEndsAt - Date.now() <= 3200)
      );
      for (const tile of this.tiles) {
        if (tile.falling) {
          if (tile.fallDelay > 0) {
            tile.fallDelay -= dt;
            tile.group.position.x = tile.baseX + (Math.random() - 0.5) * 0.08;
          } else {
            tile.fallVy -= 16 * dt;
            tile.group.position.y += tile.fallVy * dt;
            tile.group.rotation.x += tile.rotVx * dt;
            tile.group.rotation.z += tile.rotVz * dt;
          }
        } else if (isUrgent) {
          tile.group.position.x = tile.baseX + Math.sin(tSec * 42 + tile.idx) * 0.03;
          tile.group.position.z = tile.baseZ + Math.cos(tSec * 38 + tile.idx) * 0.03;
        } else if (!tile.glowing) {
          tile.group.position.x = tile.baseX;
          tile.group.position.z = tile.baseZ;
        }
      }

      const lerpFactor = Math.min(1, dt * 14);
      for (const rec of this.players.values()) {
        rec.curX += (rec.targetX - rec.curX) * lerpFactor;
        rec.curZ += (rec.targetZ - rec.curZ) * lerpFactor;
        const p = rec.parts;
        if (!p) continue;

        if (rec.falling) {
          p.root.visible = true;
          p.shadowDisc.visible = false;
          rec.fallVy -= 15 * dt;
          rec.fallY += rec.fallVy * dt;
          p.root.position.set(rec.curX, 0.08 + rec.fallY, rec.curZ);
          p.bodyGrp.rotation.x += dt * 4.5;
          p.bodyGrp.rotation.z += dt * 3.2;
          p.leftArm.rotation.z = -2.4;
          p.rightArm.rotation.z = 2.4;
          if (rec.fallY < -14) p.root.visible = false;
        } else if (rec.alive) {
          p.root.visible = true;
          p.shadowDisc.visible = true;
          let hopY = 0;
          let tiltX = 0;
          let armForwardZ = 0;
          if (rec.expr === 'push') {
            // 두 팔을 앞으로 쭉 뻗어 힘껏 손으로 미는 모션!
            hopY = 0.06;
            tiltX = 0.26;
            armForwardZ = 0.14;
            p.leftArm.rotation.x = -1.62;
            p.rightArm.rotation.x = -1.62;
            p.leftArm.rotation.z = 0.20;
            p.rightArm.rotation.z = -0.20;
            p.leftLeg.rotation.x = 0.25;
            p.rightLeg.rotation.x = -0.25;
          } else if (rec.expr === 'pushed') {
            // 밀려서 깜짝 놀라며 뒤로 젖혀지는 모션!
            hopY = 0.10;
            tiltX = -0.30;
            p.leftArm.rotation.x = -0.45;
            p.rightArm.rotation.x = -0.45;
            p.leftArm.rotation.z = -1.75;
            p.rightArm.rotation.z = 1.75;
            p.leftLeg.rotation.x = -0.35;
            p.rightLeg.rotation.x = 0.35;
          } else if (rec.expr === 'happy') {
            hopY = Math.abs(Math.sin(tSec * 9 + rec.walkPhase)) * 0.34;
            p.leftArm.rotation.x = 0;
            p.rightArm.rotation.x = 0;
            p.leftArm.rotation.z = -2.6;
            p.rightArm.rotation.z = 2.6;
            p.leftLeg.rotation.x = 0;
            p.rightLeg.rotation.x = 0;
          } else if (rec.moving) {
            rec.walkPhase += dt * 14;
            hopY = Math.abs(Math.sin(rec.walkPhase)) * 0.10;
            p.leftLeg.rotation.x = Math.sin(rec.walkPhase) * 0.65;
            p.rightLeg.rotation.x = -Math.sin(rec.walkPhase) * 0.65;
            p.leftArm.rotation.x = -Math.sin(rec.walkPhase) * 0.55;
            p.rightArm.rotation.x = Math.sin(rec.walkPhase) * 0.55;
            p.leftArm.rotation.z = 0;
            p.rightArm.rotation.z = 0;
          } else {
            p.leftLeg.rotation.x *= 0.8;
            p.rightLeg.rotation.x *= 0.8;
            p.leftArm.rotation.x *= 0.8;
            p.rightArm.rotation.x *= 0.8;
            p.leftArm.rotation.z *= 0.8;
            p.rightArm.rotation.z *= 0.8;
          }
          p.leftArm.position.z += (armForwardZ - p.leftArm.position.z) * 0.45;
          p.rightArm.position.z += (armForwardZ - p.rightArm.position.z) * 0.45;
          const baseY = rec.podiumY != null ? rec.podiumY : 0.06;
          p.root.position.set(rec.curX, baseY, rec.curZ);
          p.bodyGrp.position.y = hopY;
          p.bodyGrp.rotation.order = 'YXZ';
          p.bodyGrp.rotation.set(tiltX, rec.facing, 0);
        }

        const faceTex = this.faceTextures[rec.expr] || this.faceTextures.normal;
        if (p.visorMat.map !== faceTex) {
          p.visorMat.map = faceTex;
          p.visorMat.needsUpdate = true;
        }
      }

      for (let i = this.effects.length - 1; i >= 0; i--) {
        const ef = this.effects[i];
        ef.age += dt;
        const prog = ef.age / ef.maxAge;
        if (prog >= 1) {
          this.scene.remove(ef.mesh);
          this.effects.splice(i, 1);
        } else {
          const sc = 1 + prog * 3.4;
          ef.mesh.scale.set(sc, sc, 1);
          ef.mesh.material.opacity = 1 - prog;
        }
      }

      for (let i = this.confetti.length - 1; i >= 0; i--) {
        const cf = this.confetti[i];
        cf.age += dt;
        cf.vy -= 9.5 * dt;
        cf.mesh.position.x += cf.vx * dt;
        cf.mesh.position.y += cf.vy * dt;
        cf.mesh.position.z += cf.vz * dt;
        cf.mesh.rotation.x += dt * 7;
        cf.mesh.rotation.y += dt * 5;
        if (cf.age > 3.2) {
          this.scene.remove(cf.mesh);
          this.confetti.splice(i, 1);
        }
      }

      // 시상식 중에는 색종이 대포가 주기적으로 팡팡!
      if (this.state && this.state.status === 'finished') {
        this.podiumConfettiTimer += dt;
        if (this.podiumConfettiTimer >= 1.9) {
          this.podiumConfettiTimer = 0;
          this.spawnConfetti();
        }
      }

      // 카메라 구도 (시상식=무대 시상대 클로즈업, 교사=정면 항공뷰, 학생=정면 추적)
      let desiredPos = new THREE.Vector3(4, 7.6, 17.6);
      let desiredLook = new THREE.Vector3(4, 2.0, 1.2);
      if (this.state && this.state.status === 'finished') {
        desiredPos.set(4, 3.85, 6.2);
        desiredLook.set(4, 2.55, -2.0);
      } else if (this.mode === 'teacher' && this.state && this.state.status === 'lobby') {
        desiredPos.set(5.5, 8.0, 18.4);
        desiredLook.set(5.5, 1.9, 1.2);
      } else if (this.mode === 'student' && !this.overviewMode && this.myId) {
        const me = this.players.get(this.myId);
        if (me && me.alive && !me.falling) {
          desiredPos.set(
            Math.max(1.2, Math.min(6.8, me.curX)),
            4.5,
            Math.max(5.5, Math.min(14.5, me.curZ + 6.8))
          );
          desiredLook.set(me.curX, 1.25, me.curZ - 3.0);
        }
      }
      this.camera.position.lerp(desiredPos, Math.min(1, dt * 5));
      this.camLook.lerp(desiredLook, Math.min(1, dt * 6));
      this.camera.lookAt(this.camLook);
    }

    // ===== WebGL 미지원 시 2D 안전 폴백 =====
    init2DFallback() {
      this.fallback2d = true;
      const c = document.createElement('canvas');
      c.width = Math.max(320, this.container.clientWidth || 800);
      c.height = Math.max(240, this.container.clientHeight || 500);
      c.style.width = '100%';
      c.style.height = '100%';
      this.container.innerHTML = '';
      this.container.appendChild(c);
      this.canvas2d = c;
      for (let i = 0; i < 64; i++) {
        this.tiles.push({ idx: i, color: 'blue', falling: false });
      }
      this._onResize = () => this.resize();
      global.addEventListener('resize', this._onResize);
    }

    render2D(dt) {
      const c = this.canvas2d;
      if (!c) return;
      const g = c.getContext('2d');
      const W = c.width;
      const H = c.height;
      g.fillStyle = '#87CEFA';
      g.fillRect(0, 0, W, H);

      const boardSize = Math.min(W - 40, H - 40);
      const ox = (W - boardSize) / 2;
      const oy = (H - boardSize) / 2;
      const cell = boardSize / 8;

      for (let i = 0; i < 64; i++) {
        const t = this.tiles[i];
        if (t.falling) continue;
        const col = i % 8;
        const row = Math.floor(i / 8);
        const hex = TILE_HEX[t.color] || TILE_HEX.blue;
        g.fillStyle = hex.css;
        g.fillRect(ox + col * cell + 3, oy + row * cell + 3, cell - 6, cell - 6);
        g.strokeStyle = '#253B52';
        g.lineWidth = 2;
        g.strokeRect(ox + col * cell + 3, oy + row * cell + 3, cell - 6, cell - 6);
      }

      const lerp = Math.min(1, dt * 14);
      for (const rec of this.players.values()) {
        if (!rec.alive) continue;
        rec.curX += (rec.targetX - rec.curX) * lerp;
        rec.curZ += (rec.targetZ - rec.curZ) * lerp;
        const px = ox + rec.curX * cell;
        const py = oy + rec.curZ * cell;
        const pal = ROBOT_PALETTES[rec.color] || ROBOT_PALETTES.cobalt;
        g.fillStyle = pal.main;
        g.fillRect(px - cell * 0.25, py - cell * 0.25, cell * 0.5, cell * 0.5);
        g.strokeStyle = rec.id === this.myId ? '#FFFFFF' : '#253B52';
        g.lineWidth = rec.id === this.myId ? 3 : 2;
        g.strokeRect(px - cell * 0.25, py - cell * 0.25, cell * 0.5, cell * 0.5);
        g.fillStyle = '#253B52';
        g.font = 'bold 12px sans-serif';
        g.textAlign = 'center';
        g.fillText(rec.name, px, py - cell * 0.32);
      }
    }

    dispose() {
      this.disposed = true;
      cancelAnimationFrame(this.rafId);
      if (this._onResize) global.removeEventListener('resize', this._onResize);
      if (this.renderer) this.renderer.dispose();
    }
  }

  global.QuizArena3D = Arena3D;
  global.QuizRobotPalettes = ROBOT_PALETTES;
  global.renderRobotPreview = renderRobotPreview;
})(window);
