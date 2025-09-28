// --- HTML ELEMENTLERİ VE OYUN DURUMU ---
const startScreen = document.getElementById('start-screen');
const startButton = document.getElementById('start-button');
const loaderElement = document.getElementById('loader');
const gameContainer = document.getElementById('game-container');
const gameCanvas = document.getElementById('gameCanvas');

let isGameRunning = false;
let animationFrameId;

// --- LABİRENT AYARLARI (GÜNCELLENDİ) ---
const MAZE_WIDTH = 41; // Büyütüldü
const MAZE_HEIGHT = 41; // Büyütüldü
const TILE_SIZE = 2;

// --- 3D SAHNE KURULUMU ---
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ canvas: gameCanvas, antialias: true });

// --- OYUN DEĞİŞKENLERİ ---
const enemies = [];
let player, exitPosition;
const walls = []; // Duvar mesh'lerini burada tutacağız
const wallMaterials = new Map(); // Orijinal duvar materyallerini saklamak için
let mazeData;
let playerCollider;
const playerColliderSize = new THREE.Vector3();

// --- YENİ KAMERA KONTROL DEĞİŞKENLERİ ---
const cameraOffset = new THREE.Vector3(0, 12, 14); // Kameranın oyuncuya başlangıç uzaklığı
const raycaster = new THREE.Raycaster();
let lastFadedWalls = [];
let isDragging = false;
let previousPointerPosition = { x: 0, y: 0 };
let pinchStartDistance = 0;

// --- OYUN BAŞLATMA MANTIĞI ---
startButton.addEventListener('click', async () => {
    startButton.style.display = 'none';
    loaderElement.style.display = 'block';
    loaderElement.innerText = "Modeller Yükleniyor...";

    try {
        setupScene();
        setupInputListeners(); // Girdi dinleyicilerini ayarla
        await loadAllModels();
        startScreen.style.display = 'none';
        gameContainer.style.display = 'block';
        isGameRunning = true;
        animate();
    } catch (error) {
        startButton.style.display = 'block';
        loaderElement.innerText = `HATA: ${error.message}. Lütfen klasör adlarını ve dosya yollarını kontrol edin.`;
        console.error("KRİTİK HATA:", error);
    }
});

function setupScene() {
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    scene.background = new THREE.Color(0x87CEEB);
    scene.add(new THREE.AmbientLight(0xffffff, 0.7));
    const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
    dirLight.position.set(30, 50, 30);
    dirLight.castShadow = true;
    dirLight.shadow.camera.top = 80; dirLight.shadow.camera.bottom = -80;
    dirLight.shadow.camera.left = -80; dirLight.shadow.camera.right = 80;
    scene.add(dirLight);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), new THREE.MeshStandardMaterial({ color: 0x228B22 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // Labirent verisini oluştur, döngüler ekle, ve sonra 3D olarak çiz
    mazeData = generateMazeData(MAZE_WIDTH, MAZE_HEIGHT);
    addLoopsToMaze(mazeData, 0.15); // Labirentin %15'i kadar ekstra yol ekle
    createMazeFromData(mazeData);
    createExitMarker();
}

// --- MODEL YÜKLEME (Değişiklik yok) ---
async function loadAllModels() {
    loaderElement.innerText = "Kaplumbağa yükleniyor...";
    const playerModel = await loadObjModel('models/kaplumbaga/', 'material.mtl', 'model.obj', 0x2E8B57);
    playerModel.scale.set(0.35, 0.35, 0.35);
    const playerBBox = new THREE.Box3().setFromObject(playerModel);
    const targetSize = new THREE.Vector3();
    playerBBox.getSize(targetSize);
    if (targetSize.y === 0) throw new Error("Kaplumbağa modelinin boyutu sıfır.");
    player = setupModel(playerModel, getPositionFromGrid(1, 1));
    playerBBox.getSize(playerColliderSize);
    playerColliderSize.multiplyScalar(0.8);
    playerCollider = new THREE.Box3();
    loaderElement.innerText = "Düşmanlar yükleniyor...";
    const [foxModel, scorpionModel, snakeModel] = await Promise.all([
        loadObjModel('models/tilki/', 'material.mtl', 'model.obj'),
        loadObjModel('models/akrep/', 'material.mtl', 'model.obj', 0x4A4A4A),
        loadObjModel('models/yilan/', 'material.mtl', 'model.obj', 0x8B4513)
    ]);
    loaderElement.innerText = "Boyutlar ayarlanıyor...";
    enemies.push({ model: normalizeAndSetupModel(foxModel, targetSize, getRandomOpenPosition()), speed: 0.04, target: foxModel.position.clone() });
    enemies.push({ model: normalizeAndSetupModel(scorpionModel, targetSize, getRandomOpenPosition()), speed: 0.03, target: scorpionModel.position.clone() });
    enemies.push({ model: normalizeAndSetupModel(snakeModel, targetSize, getRandomOpenPosition()), speed: 0.025, target: snakeModel.position.clone() });
}

function normalizeAndSetupModel(model, targetSize, position) {
    const currentBBox = new THREE.Box3().setFromObject(model);
    const currentSize = new THREE.Vector3();
    currentBBox.getSize(currentSize);
    if (currentSize.y > 0) {
        const scaleFactor = targetSize.y / currentSize.y;
        model.scale.set(scaleFactor, scaleFactor, scaleFactor);
    }
    return setupModel(model, position);
}

function setupModel(model, position) {
    model.position.copy(position);
    model.traverse(node => { if (node.isMesh) node.castShadow = true; });
    scene.add(model);
    return model;
}

function loadObjModel(path, mtlFile, objFile, fallbackColor) {
    return new Promise((resolve, reject) => {
        const mtlLoader = new THREE.MTLLoader();
        mtlLoader.setPath(path);
        mtlLoader.load(mtlFile, (materials) => {
            materials.preload();
            new THREE.OBJLoader().setMaterials(materials).setPath(path).load(objFile, resolve, undefined, () => reject(new Error(`'${path}${objFile}' yüklenemedi`)));
        }, undefined, () => {
            console.warn(`MTL dosyası bulunamadı: ${path}. Yedek renk kullanılacak.`);
            new THREE.OBJLoader().setPath(path).load(objFile, (object) => {
                if (fallbackColor) {
                    object.traverse(node => { if (node.isMesh) node.material = new THREE.MeshStandardMaterial({ color: fallbackColor }); });
                }
                resolve(object);
            }, undefined, () => reject(new Error(`'${path}${objFile}' (MTL'siz) yüklenemedi`)));
        });
    });
}


// --- GÜNCELLENMİŞ LABİRENT OLUŞTURMA ---
function generateMazeData(width, height) { const grid = Array(height).fill(null).map(() => Array(width).fill(1)); const stack = []; const startRow = 1, startCol = 1; grid[startRow][startCol] = 0; stack.push([startRow, startCol]); while (stack.length > 0) { const [r, c] = stack[stack.length - 1]; const neighbors = []; if (r > 1 && grid[r - 2][c] === 1) neighbors.push([r - 2, c, r - 1, c]); if (r < height - 2 && grid[r + 2][c] === 1) neighbors.push([r + 2, c, r + 1, c]); if (c > 1 && grid[r][c - 2] === 1) neighbors.push([r, c - 2, r, c - 1]); if (c < width - 2 && grid[r][c + 2] === 1) neighbors.push([r, c + 2, r, c + 1]); if (neighbors.length > 0) { const [nextR, nextC, wallR, wallC] = neighbors[Math.floor(Math.random() * neighbors.length)]; grid[nextR][nextC] = 0; grid[wallR][wallC] = 0; stack.push([nextR, nextC]); } else { stack.pop(); } } return grid; }

// YENİ FONKSİYON: Labirente döngüler ve alternatif yollar ekler
function addLoopsToMaze(data, removalRatio = 0.15) {
    const width = data[0].length;
    const height = data.length;
    const wallsToRemove = Math.floor(width * height * removalRatio);
    let removedCount = 0;

    while (removedCount < wallsToRemove) {
        // İç duvarlardan rastgele birini seç (kenarlar hariç)
        const r = Math.floor(Math.random() * (height - 2)) + 1;
        const c = Math.floor(Math.random() * (width - 2)) + 1;
        
        // Eğer seçilen yer bir duvarsa, onu yola çevir
        if (data[r][c] === 1) {
            data[r][c] = 0;
            removedCount++;
        }
    }
}

function createMazeFromData(data) {
    const wallHeight = 3;
    const wallGeometry = new THREE.BoxGeometry(TILE_SIZE, wallHeight, TILE_SIZE);
    
    for (let i = 0; i < data.length; i++) {
        for (let j = 0; j < data[i].length; j++) {
            if (data[i][j] === 1) {
                // Her duvara klonlanmış materyal vererek şeffaflığı ayrı ayrı kontrol et
                const wallMaterial = new THREE.MeshStandardMaterial({ color: 0x663300 });
                const wall = new THREE.Mesh(wallGeometry, wallMaterial);
                const pos = getPositionFromGrid(i, j);
                wall.position.set(pos.x, wallHeight / 2, pos.z);
                wall.castShadow = true;
                wall.receiveShadow = true;
                scene.add(wall);
                walls.push(wall);
                wallMaterials.set(wall, wallMaterial); // Orijinal materyali sakla
            }
        }
    }
}

function createExitMarker() { exitPosition = getPositionFromGrid(MAZE_HEIGHT - 2, MAZE_WIDTH - 2); const exitMarker = new THREE.Mesh(new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE), new THREE.MeshStandardMaterial({ color: 0x00FF00, side: THREE.DoubleSide })); exitMarker.position.set(exitPosition.x, 0.01, exitPosition.z); exitMarker.rotation.x = -Math.PI / 2; scene.add(exitMarker); }
function getPositionFromGrid(row, col) { const offsetX = -((MAZE_WIDTH - 1) / 2) * TILE_SIZE; const offsetZ = -((MAZE_HEIGHT - 1) / 2) * TILE_SIZE; return new THREE.Vector3((col * TILE_SIZE) + offsetX, 0, (row * TILE_SIZE) + offsetZ); }
function getGridFromPosition(x, z) { const offsetX = -((MAZE_WIDTH - 1) / 2) * TILE_SIZE; const offsetZ = -((MAZE_HEIGHT - 1) / 2) * TILE_SIZE; return { row: Math.round((z - offsetZ) / TILE_SIZE), col: Math.round((x - offsetX) / TILE_SIZE) }; }
function isCellOpen(row, col) { return mazeData[row] && mazeData[row][col] === 0; }
function getRandomOpenPosition() { let row, col; do { row = Math.floor(Math.random() * (MAZE_HEIGHT - 2)) + 1; col = Math.floor(Math.random() * (MAZE_WIDTH - 2)) + 1; } while ((row < 5 && col < 5) || !isCellOpen(row, col)); return getPositionFromGrid(row, col); }
const keys = { w: false, a: false, s: false, d: false, ArrowUp: false, ArrowLeft: false, ArrowDown: false, ArrowRight: false };

// --- YENİ GİRDİ SİSTEMİ (KAMERA KONTROLÜ İÇİN) ---
function setupInputListeners() {
    window.addEventListener('keydown', (e) => { if (keys[e.key] !== undefined) keys[e.key] = true; });
    window.addEventListener('keyup', (e) => { if (keys[e.key] !== undefined) keys[e.key] = false; });
    
    // Mobil Kontrol Butonları
    document.getElementById('up').addEventListener('pointerdown', () => { keys.w = true; });
    document.getElementById('up').addEventListener('pointerup', () => { keys.w = false; });
    document.getElementById('down').addEventListener('pointerdown', () => { keys.s = true; });
    document.getElementById('down').addEventListener('pointerup', () => { keys.s = false; });
    document.getElementById('left').addEventListener('pointerdown', () => { keys.a = true; });
    document.getElementById('left').addEventListener('pointerup', () => { keys.a = false; });
    document.getElementById('right').addEventListener('pointerdown', () => { keys.d = true; });
    document.getElementById('right').addEventListener('pointerup', () => { keys.d = false; });

    // Fare ve Dokunmatik Kamera Kontrolleri
    gameCanvas.addEventListener('pointerdown', onPointerDown);
    gameCanvas.addEventListener('pointermove', onPointerMove);
    gameCanvas.addEventListener('pointerup', onPointerUp);
    gameCanvas.addEventListener('wheel', onWheel, { passive: false });
}

function onPointerDown(event) {
    if (event.pointerType === 'touch' && event.touches.length === 2) {
        const dx = event.touches[0].clientX - event.touches[1].clientX;
        const dy = event.touches[0].clientY - event.touches[1].clientY;
        pinchStartDistance = Math.sqrt(dx * dx + dy * dy);
        isDragging = false;
    } else {
        isDragging = true;
        previousPointerPosition.x = event.clientX || event.touches[0].clientX;
        previousPointerPosition.y = event.clientY || event.touches[0].clientY;
    }
}

function onPointerMove(event) {
    // Dokunmatik Pinch-to-Zoom
    if (event.pointerType === 'touch' && event.touches.length === 2) {
        const dx = event.touches[0].clientX - event.touches[1].clientX;
        const dy = event.touches[0].clientY - event.touches[1].clientY;
        const currentDistance = Math.sqrt(dx * dx + dy * dy);
        const zoomAmount = (pinchStartDistance - currentDistance) * 0.03;
        cameraOffset.multiplyScalar(1 + zoomAmount / cameraOffset.length());
        pinchStartDistance = currentDistance;
        return; // Sürüklemeyi engelle
    }

    if (!isDragging) return;
    const clientX = event.clientX || event.touches[0].clientX;
    const clientY = event.clientY || event.touches[0].clientY;

    const deltaX = clientX - previousPointerPosition.x;
    const deltaY = clientY - previousPointerPosition.y;

    // Yatay dönüş
    const angleX = deltaX * 0.005;
    cameraOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), angleX);

    // Dikey dönüş
    const angleY = deltaY * 0.005;
    const verticalAxis = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), cameraOffset).normalize();
    cameraOffset.applyAxisAngle(verticalAxis, angleY);

    previousPointerPosition.x = clientX;
    previousPointerPosition.y = clientY;
}

function onPointerUp() {
    isDragging = false;
    pinchStartDistance = 0;
}

function onWheel(event) {
    event.preventDefault();
    const zoomAmount = event.deltaY * 0.01;
    cameraOffset.multiplyScalar(1 + zoomAmount / cameraOffset.length());
    // Kameranın çok yakına veya uzağa gitmesini engelle
    cameraOffset.clampLength(5, 50);
}


// --- ANA OYUN DÖNGÜSÜ ---
const playerSpeed = 0.12;
function animate() {
    if (!isGameRunning) return;
    animationFrameId = requestAnimationFrame(animate);
    updatePlayerMovement();
    updateEnemies();
    updateCamera(); // Kamera her frame'de güncellenecek
    if (player.position.distanceTo(exitPosition) < TILE_SIZE / 2) gameWon();
    renderer.render(scene, camera);
}

// --- TAMAMEN YENİLENMİŞ KAMERA GÜNCELLEME FONKSİYONU ---
function updateCamera() {
    if (!player) return;

    // 1. Hedef kamera pozisyonunu hesapla
    const targetPosition = player.position.clone().add(cameraOffset);
    camera.position.lerp(targetPosition, 0.1);
    camera.lookAt(player.position);

    // 2. Önceki şeffaf duvarları eski haline getir
    lastFadedWalls.forEach(wall => {
        const originalMaterial = wallMaterials.get(wall);
        if (wall.material !== originalMaterial) {
            wall.material = originalMaterial;
            wall.material.transparent = false;
            wall.material.opacity = 1.0;
        }
    });
    lastFadedWalls = [];

    // 3. Kamera ile oyuncu arasına giren duvarları bul
    const direction = new THREE.Vector3().subVectors(player.position, camera.position).normalize();
    raycaster.set(camera.position, direction);
    const intersects = raycaster.intersectObjects(walls, false);

    // 4. Kesişen duvarları şeffaf yap
    if (intersects.length > 0) {
        const playerDistance = camera.position.distanceTo(player.position);
        intersects.forEach(intersect => {
            // Sadece oyuncudan daha yakın olan duvarları şeffaf yap
            if (intersect.distance < playerDistance) {
                const wall = intersect.object;
                if (!wall.material.transparent) {
                    const originalMaterial = wallMaterials.get(wall);
                    wall.material = originalMaterial.clone(); // Materyali klonla
                    wall.material.transparent = true;
                    wall.material.opacity = 0.3; // Şeffaflık derecesi
                }
                lastFadedWalls.push(wall);
            }
        });
    }
}


function updatePlayerMovement() {
    if (!player) return;
    const moveDirection = new THREE.Vector3(0, 0, 0);

    // Kamera açısına göre hareket yönünü belirle
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    forward.y = 0;
    forward.normalize();

    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), forward).normalize();

    if (keys.w || keys.ArrowUp) moveDirection.add(forward);
    if (keys.s || keys.ArrowDown) moveDirection.sub(forward);
    if (keys.a || keys.ArrowLeft) moveDirection.add(right);
    if (keys.d || keys.ArrowRight) moveDirection.sub(right);

    if (moveDirection.lengthSq() > 0) {
        moveDirection.normalize().multiplyScalar(playerSpeed);
        player.lookAt(player.position.clone().add(moveDirection));

        // Çarpışma kontrolü
        const originalPosition = player.position.clone();
        player.position.x += moveDirection.x;
        playerCollider.setFromCenterAndSize(player.position, playerColliderSize);
        for (const wall of walls) {
            if (playerCollider.intersectsBox(new THREE.Box3().setFromObject(wall))) {
                player.position.x = originalPosition.x;
                break;
            }
        }
        const midPosition = player.position.clone();
        player.position.z += moveDirection.z;
        playerCollider.setFromCenterAndSize(player.position, playerColliderSize);
        for (const wall of walls) {
            if (playerCollider.intersectsBox(new THREE.Box3().setFromObject(wall))) {
                player.position.z = midPosition.z;
                break;
            }
        }
    }
}

// --- Düşman ve Oyun Durumu Fonksiyonları (Değişiklik yok) ---
function updateEnemies() { const playerGridPos = getGridFromPosition(player.position.x, player.position.z); enemies.forEach(enemy => { if (enemy.model.position.distanceTo(enemy.target) < 0.5) { const currentGridPos = getGridFromPosition(enemy.model.position.x, enemy.model.position.z); const possibleMoves = []; if (isCellOpen(currentGridPos.row - 1, currentGridPos.col)) possibleMoves.push({ row: currentGridPos.row - 1, col: currentGridPos.col }); if (isCellOpen(currentGridPos.row + 1, currentGridPos.col)) possibleMoves.push({ row: currentGridPos.row + 1, col: currentGridPos.col }); if (isCellOpen(currentGridPos.row, currentGridPos.col - 1)) possibleMoves.push({ row: currentGridPos.row, col: currentGridPos.col - 1 }); if (isCellOpen(currentGridPos.row, currentGridPos.col + 1)) possibleMoves.push({ row: currentGridPos.row, col: currentGridPos.col + 1 }); let bestMove = possibleMoves.length > 0 ? possibleMoves[0] : null; let minDistance = Infinity; for (const move of possibleMoves) { const distance = Math.abs(move.row - playerGridPos.row) + Math.abs(move.col - playerGridPos.col); if (distance < minDistance) { minDistance = distance; bestMove = move; } } if (bestMove) enemy.target = getPositionFromGrid(bestMove.row, bestMove.col); } const direction = new THREE.Vector3().subVectors(enemy.target, enemy.model.position); if (direction.length() > 0.01) { enemy.model.position.add(direction.normalize().multiplyScalar(enemy.speed / 5)); enemy.model.lookAt(player.position); } if (player.position.distanceTo(enemy.model.position) < 1.2) gameOver(); }); }
function gameWon() { isGameRunning = false; cancelAnimationFrame(animationFrameId); setTimeout(() => { alert("Tebrikler, çıkışı buldun! Tekrar oynamak için sayfayı yenile."); document.location.reload(); }, 100); }
function gameOver() { isGameRunning = false; cancelAnimationFrame(animationFrameId); setTimeout(() => { alert("Yakalandın! Tekrar denemek için sayfayı yenile."); document.location.reload(); }, 100); }
window.addEventListener('resize', () => { camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix(); renderer.setSize(window.innerWidth, window.innerHeight); });