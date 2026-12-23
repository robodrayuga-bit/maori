import java.awt.Color;
import java.awt.Dimension;
import java.awt.Font;
import java.awt.FontMetrics;
import java.awt.GradientPaint;
import java.awt.Graphics;
import java.awt.Graphics2D;
import java.awt.Rectangle;
import java.awt.RenderingHints;
import java.awt.event.ActionEvent;
import java.awt.event.ActionListener;
import java.awt.event.KeyAdapter;
import java.awt.event.KeyEvent;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import javax.swing.JFrame;
import javax.swing.JPanel;
import javax.swing.SwingUtilities;
import javax.swing.Timer;

/**
 * Maori - a small Mario-like 2D platformer for Windows PCs.
 *
 * Run it with run.bat (double-click), or from PowerShell:
 *   javac -encoding UTF-8 Main.java
 *   java Main
 *
 * No image files are required: everything is drawn with Java2D,
 * so the game starts even if a sprites folder is missing.
 * Run it with a Windows JDK, not inside WSL, so the window is
 * drawn by Windows directly.
 */
public class Main extends JPanel implements ActionListener {

    private static final int TILE = 48;
    private static final int VIEW_W = 960;
    private static final int VIEW_H = 576;
    private static final int FPS = 60;

    private static final double GRAVITY = 0.6;
    private static final double WALK_SPEED = 4.2;
    private static final double DASH_SPEED = 6.6;
    private static final double JUMP_SPEED = -13.2;
    private static final double STOMP_BOUNCE = -8.5;

    // '#' ground, 'B' brick, '?' question block, 'P' pipe,
    // 'o' coin, 'E' enemy, 'G' goal flag, 'S' start
    private static final String[] LEVEL = {
        "                                                                                          ",
        "                                                                                          ",
        "                                                                                          ",
        "                 o o o                       o o                     o o o                ",
        "                B ? B ? B                   B ? B               B ? B ? B                 ",
        "                                                                                G         ",
        "        o                  E              P                         P      E    G         ",
        "  S           E                           P             E           P           G         ",
        "####################    ##################P########    #########################G#########",
        "####################    ##################P########    #########################G#########",
        "####################    ##################P########    #########################G#########",
        "####################    ##################P########    #########################G#########"
    };

    private static class Block {
        final int x, y;
        char type;
        int bump;

        Block(int x, int y, char type) {
            this.x = x;
            this.y = y;
            this.type = type;
        }

        Rectangle bounds() {
            return new Rectangle(x, y, TILE, TILE);
        }
    }

    private static class Coin {
        final int x, y;
        boolean taken;

        Coin(int x, int y) {
            this.x = x;
            this.y = y;
        }
    }

    private static class Enemy {
        double x, y, vx = -1.4, vy = 0;
        final int w = 40, h = 32;
        boolean alive = true;

        Enemy(double x, double y) {
            this.x = x;
            this.y = y;
        }

        Rectangle bounds() {
            return new Rectangle((int) Math.round(x), (int) Math.round(y), w, h);
        }
    }

    private final List<Block> blocks = new ArrayList<Block>();
    private final List<Coin> coins = new ArrayList<Coin>();
    private final List<Enemy> enemies = new ArrayList<Enemy>();
    private final Timer timer;

    private boolean left, right, jumpHeld, dash;
    private double px, py, vx, vy;
    private final int pw = 36, ph = 44;
    private boolean onGround, facingRight = true;
    private int coyote, jumpBuffer;

    private double cameraX;
    private int levelWidth;
    private int coinCount, score, timeLeft, frame;
    private boolean gameOver, cleared;

    public Main() {
        setPreferredSize(new Dimension(VIEW_W, VIEW_H));
        setFocusable(true);
        setBackground(new Color(92, 168, 252));
        addKeyListener(new KeyAdapter() {
            @Override
            public void keyPressed(KeyEvent e) {
                int c = e.getKeyCode();
                if (c == KeyEvent.VK_LEFT || c == KeyEvent.VK_A) left = true;
                if (c == KeyEvent.VK_RIGHT || c == KeyEvent.VK_D) right = true;
                if (c == KeyEvent.VK_SHIFT) dash = true;
                if (c == KeyEvent.VK_SPACE || c == KeyEvent.VK_UP || c == KeyEvent.VK_W) {
                    if (!jumpHeld) jumpBuffer = 8;
                    jumpHeld = true;
                }
                if (c == KeyEvent.VK_R) reset();
            }

            @Override
            public void keyReleased(KeyEvent e) {
                int c = e.getKeyCode();
                if (c == KeyEvent.VK_LEFT || c == KeyEvent.VK_A) left = false;
                if (c == KeyEvent.VK_RIGHT || c == KeyEvent.VK_D) right = false;
                if (c == KeyEvent.VK_SHIFT) dash = false;
                if (c == KeyEvent.VK_SPACE || c == KeyEvent.VK_UP || c == KeyEvent.VK_W) {
                    jumpHeld = false;
                    if (vy < -5) vy = -5; // short hop when released early
                }
            }
        });
        reset();
        timer = new Timer(1000 / FPS, this);
        timer.start();
    }

    private void reset() {
        blocks.clear();
        coins.clear();
        enemies.clear();
        px = 96;
        py = 300;
        vx = 0;
        vy = 0;
        cameraX = 0;
        coinCount = 0;
        score = 0;
        timeLeft = 300 * FPS;
        frame = 0;
        gameOver = false;
        cleared = false;
        facingRight = true;

        int maxCols = 0;
        for (int row = 0; row < LEVEL.length; row++) {
            String line = LEVEL[row];
            maxCols = Math.max(maxCols, line.length());
            for (int col = 0; col < line.length(); col++) {
                char c = line.charAt(col);
                int x = col * TILE;
                int y = row * TILE;
                if (c == '#' || c == 'B' || c == '?' || c == 'P' || c == 'G') {
                    blocks.add(new Block(x, y, c));
                } else if (c == 'o') {
                    coins.add(new Coin(x + TILE / 2, y + TILE / 2));
                } else if (c == 'E') {
                    enemies.add(new Enemy(x + 4, y + TILE - 32));
                } else if (c == 'S') {
                    px = x;
                    py = y;
                }
            }
        }
        levelWidth = maxCols * TILE;
    }

    @Override
    public void actionPerformed(ActionEvent e) {
        if (!gameOver && !cleared) {
            frame++;
            if (timeLeft > 0) timeLeft--;
            if (timeLeft == 0) gameOver = true;
            updatePlayer();
            updateEnemies();
            updateCamera();
        }
        repaint();
    }

    private Rectangle playerRect() {
        return new Rectangle((int) Math.round(px), (int) Math.round(py), pw, ph);
    }

    private void updatePlayer() {
        double speed = dash ? DASH_SPEED : WALK_SPEED;
        vx = 0;
        if (left) {
            vx = -speed;
            facingRight = false;
        }
        if (right) {
            vx = speed;
            facingRight = true;
        }

        if (onGround) coyote = 7;
        else if (coyote > 0) coyote--;
        if (jumpBuffer > 0) jumpBuffer--;

        if (jumpBuffer > 0 && (onGround || coyote > 0)) {
            vy = JUMP_SPEED;
            onGround = false;
            coyote = 0;
            jumpBuffer = 0;
        }

        vy = Math.min(vy + GRAVITY, 15);

        // Horizontal movement and collision.
        px += vx;
        if (px < cameraX) px = cameraX;
        if (px > levelWidth - pw) px = levelWidth - pw;
        Rectangle rx = playerRect();
        for (Block b : blocks) {
            if (b.type == 'G') continue;
            if (rx.intersects(b.bounds())) {
                if (vx > 0) px = b.x - pw;
                else if (vx < 0) px = b.x + TILE;
                rx.x = (int) Math.round(px);
            }
        }

        // Vertical movement and collision.
        double previousBottom = py + ph;
        py += vy;
        onGround = false;
        Rectangle ry = playerRect();
        for (Block b : blocks) {
            if (b.type == 'G') continue;
            if (ry.intersects(b.bounds())) {
                if (vy > 0) {
                    py = b.y - ph;
                    vy = 0;
                    onGround = true;
                } else if (vy < 0) {
                    py = b.y + TILE;
                    vy = 0;
                    if (b.type == '?') {
                        b.type = 'U';
                        b.bump = -10;
                        coinCount++;
                        score += 200;
                    } else if (b.type == 'B') {
                        b.bump = -6;
                        score += 50;
                    }
                }
                ry.y = (int) Math.round(py);
            }
        }
        for (Block b : blocks) {
            if (b.bump < 0) b.bump++;
        }

        Rectangle pr = playerRect();
        for (Coin coin : coins) {
            if (!coin.taken && pr.intersects(new Rectangle(coin.x - 13, coin.y - 13, 26, 26))) {
                coin.taken = true;
                coinCount++;
                score += 100;
            }
        }
        for (Block b : blocks) {
            if (b.type == 'G' && pr.intersects(b.bounds())) {
                cleared = true;
                score += Math.max(0, timeLeft / FPS) * 10;
                break;
            }
        }
        if (py > VIEW_H + 80) gameOver = true;
        // Keep the stomp check honest about where the feet were.
        if (previousBottom < 0) gameOver = true;
    }

    private void updateEnemies() {
        Rectangle pr = playerRect();
        Iterator<Enemy> it = enemies.iterator();
        while (it.hasNext()) {
            Enemy enemy = it.next();
            if (!enemy.alive) {
                it.remove();
                continue;
            }
            if (Math.abs(enemy.x - px) > VIEW_W) continue;

            enemy.vy = Math.min(enemy.vy + GRAVITY, 13);

            enemy.x += enemy.vx;
            Rectangle ex = enemy.bounds();
            boolean hitWall = false;
            for (Block b : blocks) {
                if (b.type == 'G') continue;
                if (ex.intersects(b.bounds())) {
                    enemy.x = enemy.vx < 0 ? b.x + TILE : b.x - enemy.w;
                    ex.x = (int) Math.round(enemy.x);
                    hitWall = true;
                }
            }
            if (hitWall) enemy.vx = -enemy.vx;

            enemy.y += enemy.vy;
            Rectangle ey = enemy.bounds();
            for (Block b : blocks) {
                if (b.type == 'G') continue;
                if (ey.intersects(b.bounds()) && enemy.vy > 0) {
                    enemy.y = b.y - enemy.h;
                    enemy.vy = 0;
                    ey.y = (int) Math.round(enemy.y);
                }
            }

            if (pr.intersects(enemy.bounds())) {
                boolean stomped = vy > 0 && py + ph - vy <= enemy.y + enemy.h * 0.6;
                if (stomped) {
                    enemy.alive = false;
                    vy = STOMP_BOUNCE;
                    onGround = false;
                    score += 200;
                } else {
                    gameOver = true;
                }
            }
            if (enemy.y > VIEW_H + 80) enemy.alive = false;
        }
    }

    private void updateCamera() {
        double target = px - VIEW_W * 0.38;
        target = Math.max(cameraX, target); // camera only moves forward
        target = Math.min(target, Math.max(0, levelWidth - VIEW_W));
        cameraX = target;
    }

    @Override
    protected void paintComponent(Graphics g) {
        super.paintComponent(g);
        Graphics2D g2 = (Graphics2D) g.create();
        g2.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        int cam = (int) Math.round(cameraX);

        drawBackground(g2, cam);
        for (Block b : blocks) drawBlock(g2, b, cam);
        for (Coin coin : coins) {
            if (!coin.taken) drawCoin(g2, coin.x - cam, coin.y);
        }
        for (Enemy enemy : enemies) {
            if (enemy.alive) drawEnemy(g2, (int) Math.round(enemy.x) - cam, (int) Math.round(enemy.y));
        }
        drawPlayer(g2, (int) Math.round(px) - cam, (int) Math.round(py));
        drawHud(g2);

        if (gameOver || cleared) {
            g2.setColor(new Color(0, 0, 0, 155));
            g2.fillRect(0, 0, VIEW_W, VIEW_H);
            g2.setColor(cleared ? new Color(255, 220, 80) : new Color(255, 100, 100));
            g2.setFont(new Font("SansSerif", Font.BOLD, 52));
            drawCentered(g2, cleared ? "STAGE CLEAR!" : "GAME OVER", VIEW_H / 2 - 16);
            g2.setColor(Color.WHITE);
            g2.setFont(new Font("SansSerif", Font.PLAIN, 22));
            drawCentered(g2, "Score: " + score + "    Press R to retry", VIEW_H / 2 + 34);
        }
        g2.dispose();
    }

    private void drawCentered(Graphics2D g2, String text, int y) {
        FontMetrics fm = g2.getFontMetrics();
        g2.drawString(text, (VIEW_W - fm.stringWidth(text)) / 2, y);
    }

    private void drawBackground(Graphics2D g2, int cam) {
        g2.setPaint(new GradientPaint(0, 0, new Color(84, 160, 255), 0, VIEW_H, new Color(190, 230, 255)));
        g2.fillRect(0, 0, VIEW_W, VIEW_H);

        g2.setColor(new Color(255, 244, 170));
        g2.fillOval(VIEW_W - 130, 42, 72, 72);

        // Clouds and hills move slower than the world (parallax).
        g2.setColor(new Color(255, 255, 255, 225));
        for (int i = 0; i < 10; i++) {
            int x = (int) ((i * 340 - cam * 0.35) % (VIEW_W + 260));
            if (x < -260) x += VIEW_W + 260;
            int y = 48 + (i % 3) * 42;
            g2.fillOval(x, y, 96, 34);
            g2.fillOval(x + 28, y - 18, 58, 38);
        }
        g2.setColor(new Color(88, 190, 96));
        for (int i = 0; i < 8; i++) {
            int x = (int) ((i * 430 - cam * 0.55) % (VIEW_W + 420));
            if (x < -420) x += VIEW_W + 420;
            g2.fillOval(x, VIEW_H - 190, 360, 210);
        }
    }

    private void drawBlock(Graphics2D g2, Block b, int cam) {
        int x = b.x - cam;
        int y = b.y + b.bump;
        if (x + TILE < 0 || x > VIEW_W) return;

        if (b.type == '#') {
            g2.setColor(new Color(166, 92, 44));
            g2.fillRect(x, y, TILE, TILE);
            g2.setColor(new Color(76, 190, 72));
            g2.fillRect(x, y, TILE, 14);
            g2.setColor(new Color(120, 62, 28));
            g2.drawRect(x, y, TILE - 1, TILE - 1);
        } else if (b.type == 'B') {
            g2.setColor(new Color(196, 84, 40));
            g2.fillRect(x, y, TILE, TILE);
            g2.setColor(new Color(120, 44, 20));
            g2.drawRect(x, y, TILE - 1, TILE - 1);
            g2.drawLine(x, y + 16, x + TILE, y + 16);
            g2.drawLine(x, y + 32, x + TILE, y + 32);
            g2.drawLine(x + 24, y, x + 24, y + 16);
            g2.drawLine(x + 12, y + 16, x + 12, y + 32);
            g2.drawLine(x + 36, y + 16, x + 36, y + 32);
            g2.drawLine(x + 24, y + 32, x + 24, y + TILE);
        } else if (b.type == '?' || b.type == 'U') {
            boolean used = b.type == 'U';
            g2.setColor(used ? new Color(150, 108, 72) : new Color(248, 184, 32));
            g2.fillRoundRect(x + 2, y + 2, TILE - 4, TILE - 4, 8, 8);
            g2.setColor(used ? new Color(104, 72, 44) : new Color(160, 96, 8));
            g2.drawRoundRect(x + 2, y + 2, TILE - 5, TILE - 5, 8, 8);
            if (!used) {
                g2.setColor(Color.WHITE);
                g2.setFont(new Font("SansSerif", Font.BOLD, 30));
                drawCenteredAt(g2, "?", x + TILE / 2, y + 35);
            }
        } else if (b.type == 'P') {
            g2.setColor(new Color(44, 168, 64));
            g2.fillRect(x + 4, y, TILE - 8, TILE);
            g2.setColor(new Color(28, 112, 42));
            g2.drawRect(x + 4, y, TILE - 9, TILE - 1);
            g2.setColor(new Color(112, 220, 128));
            g2.fillRect(x + 11, y + 3, 7, TILE - 6);
        } else if (b.type == 'G') {
            g2.setColor(new Color(70, 70, 80));
            g2.fillRect(x + TILE / 2 - 3, y, 6, TILE);
            g2.setColor(new Color(36, 190, 90));
            int[] xs = {x + TILE / 2 + 3, x + TILE - 3, x + TILE / 2 + 3};
            int[] ys = {y + 4, y + 16, y + 28};
            g2.fillPolygon(xs, ys, 3);
        }
    }

    private void drawCenteredAt(Graphics2D g2, String text, int centerX, int baselineY) {
        FontMetrics fm = g2.getFontMetrics();
        g2.drawString(text, centerX - fm.stringWidth(text) / 2, baselineY);
    }

    private void drawCoin(Graphics2D g2, int cx, int cy) {
        int w = (int) (18 + 8 * Math.abs(Math.sin(frame * 0.08)));
        g2.setColor(new Color(255, 205, 40));
        g2.fillOval(cx - w / 2, cy - 14, w, 28);
        g2.setColor(new Color(190, 130, 10));
        g2.drawOval(cx - w / 2, cy - 14, w, 28);
    }

    private void drawEnemy(Graphics2D g2, int x, int y) {
        g2.setColor(new Color(126, 84, 196));
        g2.fillRoundRect(x, y + 6, 40, 24, 18, 18);
        g2.setColor(new Color(92, 54, 152));
        g2.fillRect(x + 3, y + 27, 13, 5);
        g2.fillRect(x + 24, y + 27, 13, 5);
        g2.setColor(Color.WHITE);
        g2.fillOval(x + 8, y + 11, 9, 11);
        g2.fillOval(x + 23, y + 11, 9, 11);
        g2.setColor(Color.BLACK);
        g2.fillOval(x + 11, y + 15, 4, 5);
        g2.fillOval(x + 26, y + 15, 4, 5);
    }

    private void drawPlayer(Graphics2D g2, int x, int y) {
        int dir = facingRight ? 1 : -1;
        // Legs (simple run cycle).
        int step = onGround && (left || right) ? (frame / 6) % 2 : 0;
        g2.setColor(new Color(40, 70, 170));
        g2.fillRect(x + 6 + (step == 0 ? 0 : 5), y + 32, 10, 10);
        g2.fillRect(x + 20 - (step == 0 ? 0 : 5), y + 32, 10, 10);
        g2.setColor(new Color(90, 48, 24));
        g2.fillRect(x + 4 + (step == 0 ? 0 : 5), y + 41, 13, 5);
        g2.fillRect(x + 19 - (step == 0 ? 0 : 5), y + 41, 13, 5);
        // Body and arms.
        g2.setColor(new Color(20, 160, 150));
        g2.fillRoundRect(x + 5, y + 18, 26, 18, 8, 8);
        g2.setColor(new Color(255, 205, 160));
        g2.fillOval(x + (dir > 0 ? 27 : 0), y + 24, 9, 9);
        // Head.
        g2.fillOval(x + 6, y + 4, 24, 22);
        g2.setColor(Color.BLACK);
        g2.fillOval(x + (dir > 0 ? 21 : 11), y + 13, 4, 5);
        // Cap.
        g2.setColor(new Color(20, 160, 150));
        g2.fillArc(x + 4, y - 2, 28, 18, 0, 180);
        g2.fillRect(x + (dir > 0 ? 18 : 2), y + 7, 17, 5);
        g2.setColor(Color.WHITE);
        g2.setFont(new Font("SansSerif", Font.BOLD, 11));
        drawCenteredAt(g2, "M", x + 18, y + 8);
    }

    private void drawHud(Graphics2D g2) {
        g2.setColor(new Color(0, 0, 0, 90));
        g2.fillRoundRect(14, 12, 470, 58, 12, 12);
        g2.setColor(Color.WHITE);
        g2.setFont(new Font("SansSerif", Font.BOLD, 20));
        g2.drawString("MAORI", 28, 38);
        g2.setFont(new Font("SansSerif", Font.PLAIN, 17));
        g2.drawString("Score " + score + "   Coins " + coinCount
                + "   Time " + Math.max(0, timeLeft / FPS), 28, 62);
        g2.setFont(new Font("SansSerif", Font.PLAIN, 15));
        g2.drawString("Move: Left/Right or A/D    Jump: Space    Dash: Shift    Retry: R",
                520, 38);
    }

    public static void main(String[] args) {
        SwingUtilities.invokeLater(new Runnable() {
            @Override
            public void run() {
                JFrame frame = new JFrame("Maori");
                Main game = new Main();
                frame.setDefaultCloseOperation(JFrame.EXIT_ON_CLOSE);
                frame.setResizable(false);
                frame.add(game);
                frame.pack();
                frame.setLocationRelativeTo(null);
                frame.setVisible(true);
                frame.toFront();
                game.requestFocusInWindow();
            }
        });
    }
}
