import java.awt.*;
import java.awt.event.*;
import java.awt.image.BufferedImage;
import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import javax.imageio.ImageIO;
import javax.swing.*;

public class Main extends JPanel implements ActionListener, KeyListener {

    private static final int TILE_SIZE = 16;
    private static final int SCALE = 4;
    private static final int SCALED_TILE = TILE_SIZE * SCALE; // 64px
    private static final int VIEW_WIDTH = 800;
    private static final int VIEW_HEIGHT = 512; // 64px * 8行
    private static final int FPS = 60;

    private static final double GRAVITY = 0.55;
    private static final double MOVE_SPEED = 4.5;
    private static final double JUMP_STRENGTH = -11.8;
    private static final double STOMP_BOUNCE = -8.0;

    // '#' = 地面, 'B' = レンガ, '?' = ハテナブロック, 'G' = ゴール, 'E' = 敵
    private static final String[] LEVEL_MAP = {
        "                                                                                ",
        "                                                                                ",
        "                                                                       G        ",
        "                 ?   B   ?                                             G        ",
        "                                     B   ?   B                         G        ",
        "                         E                        E                    G        ",
        "##################################      ##################      ################",
        "##################################      ##################      ################"
    };

    private final Timer timer;
    private boolean leftPressed, rightPressed, jumpPressed;

    // 画像格納用
    private BufferedImage bgImage;
    private BufferedImage playerImage;
    private BufferedImage enemyImage;
    private final Map<Character, BufferedImage> blockImages = new HashMap<>();

    // プレイヤー状態
    private double px = 80;
    private double py = 200;
    private final int pw = 44;
    private final int ph = 56;
    private double vx = 0;
    private double vy = 0;
    private boolean onGround = false;
    private boolean facingRight = true;

    // ゲーム状態
    private double cameraX = 0;
    private int coins = 0;
    private boolean gameOver = false;
    private boolean stageCleared = false;
    private int levelWidthPx;

    private static class Block {
        int x, y, w, h;
        char type; // '#', 'B', '?', 'U', 'G'
        int bumpOffset = 0;

        Block(int x, int y, int w, int h, char type) {
            this.x = x;
            this.y = y;
            this.w = w;
            this.h = h;
            this.type = type;
        }

        Rectangle getBounds() {
            return new Rectangle(x, y, w, h);
        }
    }

    private static class Enemy {
        double x, y;
        int w = 52, h = 48;
        double vx = -1.6;
        double vy = 0;
        boolean alive = true;

        Enemy(double x, double y) {
            this.x = x;
            this.y = y;
        }

        Rectangle getBounds() {
            return new Rectangle((int) Math.round(x), (int) Math.round(y), w, h);
        }
    }

    private final List<Block> blocks = new ArrayList<>();
    private final List<Enemy> enemies = new ArrayList<>();

    public Main() {
        setPreferredSize(new Dimension(VIEW_WIDTH, VIEW_HEIGHT));
        setFocusable(true);
        addKeyListener(this);

        loadImages();
        initLevel();

        timer = new Timer(1000 / FPS, this);
        timer.start();
    }

    private void loadImages() {
        bgImage = loadOrFallback("sprites/bg.png", VIEW_WIDTH, VIEW_HEIGHT, new Color(92, 148, 252));
        playerImage = loadOrFallback("sprites/player.png", pw, ph, new Color(225, 35, 35));
        enemyImage = loadOrFallback("sprites/enemy.png", 52, 48, new Color(165, 55, 25));

        blockImages.put('#', loadOrFallback("sprites/ground.png", SCALED_TILE, SCALED_TILE, new Color(184, 76, 24)));
        blockImages.put('B', loadOrFallback("sprites/brick.png", SCALED_TILE, SCALED_TILE, new Color(216, 104, 48)));
        blockImages.put('?', loadOrFallback("sprites/question.png", SCALED_TILE, SCALED_TILE, new Color(252, 188, 36)));
        blockImages.put('U', loadOrFallback("sprites/used.png", SCALED_TILE, SCALED_TILE, new Color(138, 102, 72)));
        blockImages.put('G', loadOrFallback("sprites/goal.png", SCALED_TILE, SCALED_TILE, new Color(60, 180, 75)));
    }

    private BufferedImage loadOrFallback(String path, int fallbackW, int fallbackH, Color fallbackColor) {
        try {
            File file = new File(path);
            if (file.exists()) {
                return ImageIO.read(file);
            }
        } catch (IOException e) {
            System.err.println("画像の読み込みに失敗しました: " + path + " (" + e.getMessage() + ")");
        }

        // 画像ファイルが無いときの代替画像
        BufferedImage img = new BufferedImage(fallbackW, fallbackH, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g2 = img.createGraphics();
        g2.setColor(fallbackColor);
        g2.fillRect(0, 0, fallbackW, fallbackH);
        g2.setColor(fallbackColor.darker());
        g2.drawRect(0, 0, fallbackW - 1, fallbackH - 1);
        g2.dispose();
        return img;
    }

    private void initLevel() {
        blocks.clear();
        enemies.clear();
        px = 80;
        py = 200;
        vx = 0;
        vy = 0;
        onGround = false;
        facingRight = true;
        cameraX = 0;
        coins = 0;
        gameOver = false;
        stageCleared = false;

        int maxCols = 0;
        for (int row = 0; row < LEVEL_MAP.length; row++) {
            String line = LEVEL_MAP[row];
            maxCols = Math.max(maxCols, line.length());
            for (int col = 0; col < line.length(); col++) {
                char c = line.charAt(col);
                int x = col * SCALED_TILE;
                int y = row * SCALED_TILE;

                if (c == '#' || c == 'B' || c == '?' || c == 'G') {
                    blocks.add(new Block(x, y, SCALED_TILE, SCALED_TILE, c));
                } else if (c == 'E') {
                    enemies.add(new Enemy(x + 6, y + (SCALED_TILE - 48)));
                }
            }
        }
        levelWidthPx = maxCols * SCALED_TILE;
    }

    @Override
    public void actionPerformed(ActionEvent e) {
        if (!gameOver && !stageCleared) {
            updatePlayer();
            updateEnemies();
            updateCamera();
        }
        repaint();
    }

    private void updatePlayer() {
        vx = 0;
        if (leftPressed) {
            vx = -MOVE_SPEED;
            facingRight = false;
        }
        if (rightPressed) {
            vx = MOVE_SPEED;
            facingRight = true;
        }

        if (jumpPressed && onGround) {
            vy = JUMP_STRENGTH;
            onGround = false;
        }

        vy += GRAVITY;
        if (vy > 14.0) vy = 14.0;

        // X軸移動と衝突
        px += vx;
        if (px < cameraX) px = cameraX;
        Rectangle pRectX = new Rectangle((int) Math.round(px), (int) Math.round(py), pw, ph);
        for (Block b : blocks) {
            if (b.type == 'G') continue;
            if (pRectX.intersects(b.getBounds())) {
                if (vx > 0) {
                    px = b.x - pw;
                } else if (vx < 0) {
                    px = b.x + b.w;
                }
                pRectX.x = (int) Math.round(px);
            }
        }

        // Y軸移動と衝突
        py += vy;
        onGround = false;
        Rectangle pRectY = new Rectangle((int) Math.round(px), (int) Math.round(py), pw, ph);
        for (Block b : blocks) {
            if (b.type == 'G') continue;
            if (pRectY.intersects(b.getBounds())) {
                if (vy > 0) {
                    py = b.y - ph;
                    vy = 0;
                    onGround = true;
                } else if (vy < 0) {
                    py = b.y + b.h;
                    vy = 0;
                    if (b.type == '?') {
                        b.type = 'U';
                        b.bumpOffset = -8;
                        coins++;
                    } else if (b.type == 'B') {
                        b.bumpOffset = -5;
                    }
                }
                pRectY.y = (int) Math.round(py);
            }
        }

        for (Block b : blocks) {
            if (b.bumpOffset < 0) {
                b.bumpOffset++;
            }
        }

        Rectangle pRect = new Rectangle((int) Math.round(px), (int) Math.round(py), pw, ph);
        for (Block b : blocks) {
            if (b.type == 'G' && pRect.intersects(b.getBounds())) {
                stageCleared = true;
                break;
            }
        }

        if (py > VIEW_HEIGHT + 40) {
            gameOver = true;
        }
    }

    private void updateEnemies() {
        Rectangle pRect = new Rectangle((int) Math.round(px), (int) Math.round(py), pw, ph);

        Iterator<Enemy> it = enemies.iterator();
        while (it.hasNext()) {
            Enemy enemy = it.next();
            if (!enemy.alive) {
                it.remove();
                continue;
            }

            if (Math.abs(enemy.x - px) > VIEW_WIDTH) continue;

            enemy.vy += GRAVITY;
            if (enemy.vy > 12.0) enemy.vy = 12.0;

            enemy.x += enemy.vx;
            Rectangle eRectX = new Rectangle((int) Math.round(enemy.x), (int) Math.round(enemy.y), enemy.w, enemy.h);
            boolean hitWall = false;
            for (Block b : blocks) {
                if (b.type == 'G') continue;
                if (eRectX.intersects(b.getBounds())) {
                    if (enemy.vx < 0) {
                        enemy.x = b.x + b.w;
                    } else {
                        enemy.x = b.x - enemy.w;
                    }
                    hitWall = true;
                }
            }
            if (hitWall) {
                enemy.vx = -enemy.vx;
            }

            enemy.y += enemy.vy;
            Rectangle eRectY = new Rectangle((int) Math.round(enemy.x), (int) Math.round(enemy.y), enemy.w, enemy.h);
            for (Block b : blocks) {
                if (b.type == 'G') continue;
                if (eRectY.intersects(b.getBounds())) {
                    if (enemy.vy > 0) {
                        enemy.y = b.y - enemy.h;
                        enemy.vy = 0;
                    }
                }
            }

            Rectangle eRect = enemy.getBounds();
            if (pRect.intersects(eRect)) {
                boolean stomped = vy > 0 && (py + ph - vy) <= (enemy.y + enemy.h * 0.55);
                if (stomped) {
                    enemy.alive = false;
                    vy = STOMP_BOUNCE;
                    onGround = false;
                    coins += 1;
                } else {
                    gameOver = true;
                }
            }

            if (enemy.y > VIEW_HEIGHT + 40) {
                enemy.alive = false;
            }
        }
    }

    private void updateCamera() {
        double targetCamX = px - VIEW_WIDTH * 0.35;
        if (targetCamX < cameraX) {
            targetCamX = cameraX;
        }
        double maxCamX = Math.max(0, levelWidthPx - VIEW_WIDTH);
        if (targetCamX > maxCamX) {
            targetCamX = maxCamX;
        }
        cameraX = targetCamX;
    }

    @Override
    protected void paintComponent(Graphics g) {
        super.paintComponent(g);
        Graphics2D g2 = (Graphics2D) g.create();

        // ドット絵の拡大をくっきりさせる
        g2.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_NEAREST_NEIGHBOR);

        int cam = (int) Math.round(cameraX);

        // 背景描画（視差スクロールで横ループ）
        drawParallaxBackground(g2, cam);

        // ブロック描画
        for (Block b : blocks) {
            int drawX = b.x - cam;
            int drawY = b.y + b.bumpOffset;
            if (drawX + b.w < 0 || drawX > VIEW_WIDTH) continue;

            BufferedImage img = blockImages.get(b.type);
            if (img != null) {
                g2.drawImage(img, drawX, drawY, b.w, b.h, null);
            }
        }

        // 敵描画
        for (Enemy enemy : enemies) {
            if (!enemy.alive) continue;
            int drawX = (int) Math.round(enemy.x) - cam;
            int drawY = (int) Math.round(enemy.y);
            if (drawX + enemy.w < 0 || drawX > VIEW_WIDTH) continue;

            g2.drawImage(enemyImage, drawX, drawY, enemy.w, enemy.h, null);
        }

        // プレイヤー描画（左向きのときは左右反転）
        int pDrawX = (int) Math.round(px) - cam;
        int pDrawY = (int) Math.round(py);
        if (facingRight) {
            g2.drawImage(playerImage, pDrawX, pDrawY, pw, ph, null);
        } else {
            g2.drawImage(playerImage, pDrawX + pw, pDrawY, -pw, ph, null);
        }

        // HUD
        g2.setColor(Color.WHITE);
        g2.setFont(new Font("Monospaced", Font.BOLD, 20));
        g2.drawString("COINS: " + coins, 24, 34);

        g2.setFont(new Font("SansSerif", Font.PLAIN, 14));
        g2.drawString("移動: A/D または ←/→  |  ジャンプ: Space/W/↑  |  リセット: R", 24, 58);

        if (gameOver || stageCleared) {
            g2.setColor(new Color(0, 0, 0, 150));
            g2.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);

            g2.setColor(stageCleared ? new Color(255, 220, 70) : new Color(255, 90, 90));
            g2.setFont(new Font("SansSerif", Font.BOLD, 42));
            String msg = stageCleared ? "STAGE CLEAR!" : "GAME OVER";
            FontMetrics fm = g2.getFontMetrics();
            g2.drawString(msg, (VIEW_WIDTH - fm.stringWidth(msg)) / 2, VIEW_HEIGHT / 2 - 10);

            g2.setColor(Color.WHITE);
            g2.setFont(new Font("SansSerif", Font.PLAIN, 20));
            String sub = "Rキーでリトライ";
            FontMetrics fm2 = g2.getFontMetrics();
            g2.drawString(sub, (VIEW_WIDTH - fm2.stringWidth(sub)) / 2, VIEW_HEIGHT / 2 + 35);
        }

        g2.dispose();
    }

    private void drawParallaxBackground(Graphics2D g2, int cam) {
        if (bgImage == null) return;
        int bgW = bgImage.getWidth();
        if (bgW <= 0) return;

        // 背景はカメラより少しゆっくり動かす（0.5倍）
        int offset = (int) ((cam * 0.5) % bgW);
        if (offset < 0) offset += bgW;

        for (int x = -offset; x < VIEW_WIDTH; x += bgW) {
            g2.drawImage(bgImage, x, 0, bgW, VIEW_HEIGHT, null);
        }
    }

    @Override
    public void keyPressed(KeyEvent e) {
        int code = e.getKeyCode();
        if (code == KeyEvent.VK_A || code == KeyEvent.VK_LEFT) leftPressed = true;
        if (code == KeyEvent.VK_D || code == KeyEvent.VK_RIGHT) rightPressed = true;
        if (code == KeyEvent.VK_SPACE || code == KeyEvent.VK_W || code == KeyEvent.VK_UP) jumpPressed = true;
        if (code == KeyEvent.VK_R) initLevel();
    }

    @Override
    public void keyReleased(KeyEvent e) {
        int code = e.getKeyCode();
        if (code == KeyEvent.VK_A || code == KeyEvent.VK_LEFT) leftPressed = false;
        if (code == KeyEvent.VK_D || code == KeyEvent.VK_RIGHT) rightPressed = false;
        if (code == KeyEvent.VK_SPACE || code == KeyEvent.VK_W || code == KeyEvent.VK_UP) jumpPressed = false;
    }

    @Override
    public void keyTyped(KeyEvent e) {}

    public static void main(String[] args) {
        SwingUtilities.invokeLater(() -> {
            JFrame frame = new JFrame("Mario-like 2D Pixel Platformer");
            frame.setDefaultCloseOperation(JFrame.EXIT_ON_CLOSE);
            frame.setResizable(false);
            frame.add(new Main());
            frame.pack();
            frame.setLocationRelativeTo(null);
            frame.setVisible(true);
        });
    }
}
