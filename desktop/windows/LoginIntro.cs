using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Windows.Forms;

internal sealed partial class SevenXWindow
{
    // Sign-in stage: the 7x mark as an extruded 3D tile. It flies in spinning, lands with a flash, a shockwave and a
    // burst of sparks, then sways, throws sparks off its lower corners and spins again every few seconds.
    // Everything is drawn with GDI+ (stacked slices for the depth), so it needs no GPU or extra runtime.
    private sealed class LoginStage : Panel
    {
        private sealed class Shape
        {
            internal PointF[] Points;
            internal Color Side, FaceTop, FaceBottom;
            internal float Near, Far;
            internal bool Plate, Cut, Front;
            // Assembly: the piece flies in from (OX, OY, OZ) turning Turn radians, starting Delay seconds in.
            internal float OX, OY, OZ, Turn, CX, CY;
            internal double Delay;
            internal int Piece;
        }

        private sealed class Spark
        {
            internal float X, Y, VX, VY, Life, Age, Size;
            internal bool Ember, Inbound;
        }

        private struct Slice
        {
            internal Shape Shape;
            internal PointF[] Points;
            internal float Z, Alpha, Flight;
            internal double Depth;
            internal bool Face;
            internal float Shade;
        }

        private struct Ripple
        {
            internal float X, Y;
            internal double Start;
        }

        private const float Thick = 13F;     // half the tile thickness (the tile is 200 units wide)
        private const float Raise = 7F;      // how far the glyphs stand out of each face
        private const double Focal = 560;
        // Timeline: the mark is assembled from nothing (HUD boot, laser-traced wireframe, scanned-in surface, glyphs
        // flying into place, energy charge), then spins in as before and lands.
        private const double Assemble = 2.75;
        private const double IntroEnd = Assemble + 1.5;
        private const double PieceTime = .55;
        private const double SpinLength = 1.45;
        private const int MaxSparks = 620;
        private static readonly double[] PieceDelay = { 1.45, 1.58, 1.72, 1.86, 1.98 };
        private static readonly float[][] PieceFrom =
        {
            new[] { -250F, -170F, 240F, -2.2F }, new[] { 40F, -330F, -200F, 1.6F }, new[] { -310F, 210F, 170F, -2.8F },
            new[] { 290F, -250F, 300F, 3.4F }, new[] { 330F, 170F, -240F, 2.6F }
        };
        private static readonly string[] HudItems = { "BOOT SEQ", "MESH TRACE", "SURFACE", "GLYPH SYNC", "CORE ENERGY" };
        private static readonly double[] HudStart = { .1, .35, 1.1, 1.45, 2.25 };
        private static readonly double[] HudEnd = { .6, 1.55, 1.7, 2.53, Assemble };

        private readonly List<Shape> shapes = new List<Shape>();
        private readonly List<Spark> sparks = new List<Spark>();
        private readonly Random random = new Random();
        private readonly Stopwatch clock = Stopwatch.StartNew();
        private readonly Timer timer = new Timer { Interval = 24 };
        private readonly bool animate = true; // the intro is part of the brand, so it runs even with Windows animations off
        private readonly Pen sparkPen = new Pen(Color.White) { StartCap = LineCap.Round, EndCap = LineCap.Round };
        private Bitmap backdrop;
        private Control card;
        private PointF center;
        private float logoPx = 180;
        private double last, nextSpin = IntroEnd + 5.5, spinStart = -1, flashAt = -10, flashPower;
        private double theta, phi, zoom = 1, fade = 1, emitDebt, emberDebt, laserDebt, chargeDebt;
        private bool landed, charged, laserOn;
        private int piecesLanded;
        private PointF laserHead;
        private Rectangle dirty;
        private readonly List<Ripple> ripples = new List<Ripple>();
        private readonly Font hudFont = SiteFonts.Mono(7.5F);
        private readonly Font hudFontBig = SiteFonts.Mono(9.5F);
        // Projection for the frame being painted.
        private double pct, pst, pcp, psp;
        private float pscale;

        internal LoginStage()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer |
                ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            BackColor = Canvas;
            BuildShapes();
            timer.Tick += delegate { Step(); };
            if (animate) timer.Start();
            else { landed = true; theta = -.38; phi = .1; }
        }

        internal Control Card
        {
            get { return card; }
            set { card = value; Controls.Add(value); PerformLayout(); }
        }

        private void BuildShapes()
        {
            Color plateSide = Color.FromArgb(44, 46, 54);
            shapes.Add(new Shape { Points = Flat(RoundRect(-100, -100, 200, 200, 46)), Plate = true, Near = -Thick, Far = Thick,
                Side = plateSide, FaceTop = Color.FromArgb(34, 36, 44), FaceBottom = Color.FromArgb(10, 11, 14) });
            Color white = Color.FromArgb(250, 250, 252), whiteLow = Color.FromArgb(188, 190, 199), whiteSide = Color.FromArgb(132, 134, 146);
            Color red = Color.FromArgb(255, 86, 108), redLow = Color.FromArgb(205, 16, 54), redSide = Color.FromArgb(128, 10, 34);
            foreach (int side in new[] { 1, -1 })
            {
                int first = shapes.Count;
                float near = side > 0 ? Thick : -Thick - Raise, far = side > 0 ? Thick + Raise : -Thick;
                float xNear = side > 0 ? Thick : -Thick - Raise - 2, xFar = side > 0 ? Thick + Raise + 2 : -Thick;
                Func<PointF[], PointF[]> mirror = points => side > 0 ? points : points.Select(p => new PointF(-p.X, p.Y)).ToArray();
                shapes.Add(new Shape { Points = mirror(Flat(RoundRect(-70, -62, 121, 20, 3))), Near = near, Far = far,
                    Side = whiteSide, FaceTop = white, FaceBottom = whiteLow });
                shapes.Add(new Shape { Points = mirror(new[] { new PointF(17, -43), new PointF(51, -43), new PointF(-1, 52), new PointF(-31, 52) }),
                    Near = near, Far = far, Side = whiteSide, FaceTop = white, FaceBottom = whiteLow });
                shapes.Add(new Shape { Points = mirror(Flat(RoundRect(-71, 39, 36, 11, 5))), Near = near, Far = far,
                    Side = redSide, FaceTop = red, FaceBottom = redLow });
                var dot = new GraphicsPath();
                dot.AddEllipse(49, -76, 16, 16);
                shapes.Add(new Shape { Points = mirror(Flat(dot)), Near = near, Far = far, Side = redSide, FaceTop = red, FaceBottom = redLow });
                shapes.Add(new Shape { Points = mirror(Cross(37, 17, 40, 9.5F)), Near = xNear, Far = xFar, Cut = true,
                    Side = redSide, FaceTop = red, FaceBottom = redLow });
                for (int k = 0; k < 5; k++)
                {
                    Shape piece = shapes[first + k];
                    RectangleF extent = Extent(piece.Points);
                    float[] from = PieceFrom[k];
                    piece.Piece = k;
                    piece.Front = side > 0;
                    piece.Delay = PieceDelay[k];
                    piece.CX = extent.X + extent.Width / 2;
                    piece.CY = extent.Y + extent.Height / 2;
                    piece.OX = from[0] * side; piece.OY = from[1]; piece.OZ = from[2] * side; piece.Turn = from[3];
                }
            }
        }

        private static GraphicsPath RoundRect(float x, float y, float w, float h, float r)
        {
            var path = new GraphicsPath();
            float d = r * 2;
            path.AddArc(x, y, d, d, 180, 90);
            path.AddArc(x + w - d, y, d, d, 270, 90);
            path.AddArc(x + w - d, y + h - d, d, d, 0, 90);
            path.AddArc(x, y + h - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }

        private static PointF[] Flat(GraphicsPath path)
        {
            using (path)
            {
                path.Flatten(null, .35F);
                return path.PathPoints;
            }
        }

        // The "x": a plus sign of arm length l and half width w, turned 45 degrees, as one outline.
        private static PointF[] Cross(float cx, float cy, float l, float w)
        {
            var plus = new[] { new PointF(-w, -l), new PointF(w, -l), new PointF(w, -w), new PointF(l, -w), new PointF(l, w), new PointF(w, w),
                new PointF(w, l), new PointF(-w, l), new PointF(-w, w), new PointF(-l, w), new PointF(-l, -w), new PointF(-w, -w) };
            double c = Math.Cos(Math.PI / 4), s = Math.Sin(Math.PI / 4);
            return plus.Select(p => new PointF((float)(cx + p.X * c - p.Y * s), (float)(cy + p.X * s + p.Y * c))).ToArray();
        }

        protected override void OnLayout(LayoutEventArgs args)
        {
            base.OnLayout(args);
            if (Width < 10 || Height < 10) return;
            int cardHeight = card == null ? 0 : card.Height;
            logoPx = (float)Math.Max(110, Math.Min(215, (Height - cardHeight - 90) * .6));
            float stage = logoPx * 1.62F;
            float top = Math.Max(8, (Height - stage - cardHeight) / 2F);
            var next = new PointF(Width / 2F, top + stage * .48F);
            if (card != null) card.Location = new Point((Width - card.Width) / 2, (int)(top + stage));
            if (backdrop == null || backdrop.Size != Size || next != center)
            {
                dirty = ClientRectangle;
                center = next;
                if (backdrop != null) backdrop.Dispose();
                backdrop = null;
            }
            Invalidate();
        }

        private void BuildBackdrop()
        {
            backdrop = new Bitmap(Width, Height, System.Drawing.Imaging.PixelFormat.Format32bppPArgb);
            using (Graphics g = Graphics.FromImage(backdrop))
            {
                g.Clear(Canvas);
                using (Pen grid = new Pen(Color.FromArgb(13, 255, 255, 255)))
                {
                    int ox = (int)center.X % 44, oy = (int)center.Y % 44;
                    for (int x = ox; x < Width; x += 44) g.DrawLine(grid, x, 0, x, Height);
                    for (int y = oy; y < Height; y += 44) g.DrawLine(grid, 0, y, Width, y);
                }
                g.SmoothingMode = SmoothingMode.AntiAlias;
                float r = Math.Max(Width, Height) * .62F;
                using (var glow = new GraphicsPath())
                {
                    glow.AddEllipse(center.X - r, center.Y - r * .8F, r * 2, r * 1.6F);
                    using (var brush = new PathGradientBrush(glow) { CenterPoint = center,
                        CenterColor = Color.FromArgb(46, Accent), SurroundColors = new[] { Color.FromArgb(0, Accent) } })
                        g.FillPath(brush, glow);
                }
                FillGlow(g, center.X, center.Y, logoPx * 1.05F, Color.FromArgb(78, Accent));
                FillGlow(g, center.X, center.Y + logoPx * .82F, logoPx * .75F, Color.FromArgb(60, Glow), .18F);
                using (var vignette = new GraphicsPath())
                {
                    vignette.AddEllipse(-Width * .35F, -Height * .35F, Width * 1.7F, Height * 1.7F);
                    using (var brush = new PathGradientBrush(vignette) { CenterColor = Color.FromArgb(0, 0, 0, 0),
                        SurroundColors = new[] { Color.FromArgb(235, 0, 0, 0) } })
                    {
                        brush.Blend = new Blend { Factors = new[] { 0F, 0F, 1F }, Positions = new[] { 0F, .45F, 1F } };
                        g.FillPath(brush, vignette);
                    }
                }
            }
        }

        private static double EaseOutCubic(double p) { return 1 - Math.Pow(1 - p, 3); }
        private static double EaseInOutCubic(double p) { return p < .5 ? 4 * p * p * p : 1 - Math.Pow(-2 * p + 2, 3) / 2; }

        private void Step()
        {
            if (IsDisposed || !Visible) return;
            Form form = FindForm();
            if (form != null && form.WindowState == FormWindowState.Minimized) return;
            double t = clock.Elapsed.TotalSeconds;
            float dt = (float)Math.Min(.05, Math.Max(0, t - last));
            last = t;
            if (t < Assemble)
            {
                double p = t / Assemble;
                theta = -4 * Math.PI - .55 * (1 - EaseOutCubic(p));
                phi = .06 + .14 * (1 - p);
                zoom = .86;
                fade = 1;
                if (laserOn)
                {
                    laserDebt += dt * 130;
                    while (laserDebt >= 1)
                    {
                        laserDebt--;
                        double a = random.NextDouble() * Math.PI * 2;
                        float speed = (float)(60 + random.NextDouble() * 240);
                        sparks.Add(new Spark { X = laserHead.X, Y = laserHead.Y, VX = (float)Math.Cos(a) * speed,
                            VY = (float)Math.Sin(a) * speed - 60, Life = (float)(.22 + random.NextDouble() * .4),
                            Size = (float)(.8 + random.NextDouble() * 1.1) });
                    }
                }
                float scale = logoPx / 200F * (float)zoom;
                for (int k = 0; k < 5; k++)
                {
                    if ((piecesLanded & (1 << k)) != 0 || t < PieceDelay[k] + PieceTime) continue;
                    piecesLanded |= 1 << k;
                    Shape piece = shapes[1 + k];
                    float x = center.X + piece.CX * scale, y = center.Y + piece.CY * scale;
                    BurstAt(x, y, 28, .42F);
                    ripples.Add(new Ripple { X = x, Y = y, Start = t });
                }
                if (t > Assemble - .55)
                {
                    chargeDebt += dt * 190;
                    while (chargeDebt >= 1)
                    {
                        chargeDebt--;
                        double a = random.NextDouble() * Math.PI * 2;
                        float r = logoPx * (float)(1.25 + random.NextDouble() * .7), speed = (float)(520 + random.NextDouble() * 420);
                        sparks.Add(new Spark { Inbound = true, X = center.X + (float)Math.Cos(a) * r, Y = center.Y + (float)Math.Sin(a) * r,
                            VX = -(float)Math.Cos(a) * speed, VY = -(float)Math.Sin(a) * speed,
                            Life = (r - logoPx * .25F) / speed, Size = (float)(.9 + random.NextDouble() * 1.2) });
                    }
                }
            }
            else if (t < IntroEnd)
            {
                if (!charged)
                {
                    charged = true;
                    Flash(.8);
                    Burst(120, .8F);
                }
                double e = EaseOutCubic((t - Assemble) / (IntroEnd - Assemble));
                theta = -4 * Math.PI * (1 - e);
                phi = .06 + .3 * Math.Sin(Math.PI * e);
                zoom = .86 + .14 * e;
                fade = 1;
                Emit(dt * 70, true);
            }
            else
            {
                if (!landed)
                {
                    landed = true;
                    Flash(1);
                    Burst(170, 1F);
                }
                double idle = t - IntroEnd;
                theta = .36 * Math.Sin(idle * .85);
                phi = .06 + .09 * Math.Sin(idle * .62);
                zoom = 1 + .018 * Math.Sin(idle * 1.9);
                fade = 1;
                if (spinStart < 0 && t >= nextSpin) spinStart = t;
                if (spinStart >= 0)
                {
                    double p = (t - spinStart) / SpinLength;
                    if (p >= 1)
                    {
                        spinStart = -1;
                        nextSpin = t + 7.5;
                        Flash(.55);
                        Burst(95, .8F);
                    }
                    else
                    {
                        theta += 2 * Math.PI * EaseInOutCubic(p);
                        Emit(dt * 90, true);
                    }
                }
                Emit(dt * 48, false);
            }
            emberDebt += dt * 9;
            while (emberDebt >= 1)
            {
                emberDebt--;
                sparks.Add(new Spark { Ember = true, X = center.X + (float)((random.NextDouble() * 2 - 1) * logoPx * 1.5), Y = center.Y + logoPx * 1.1F,
                    VX = (float)(random.NextDouble() * 24 - 12), VY = -(float)(18 + random.NextDouble() * 34),
                    Life = (float)(3 + random.NextDouble() * 3), Size = (float)(1.2 + random.NextDouble() * 1.8) });
            }
            float drag = (float)Math.Pow(.55, dt);
            for (int i = sparks.Count - 1; i >= 0; i--)
            {
                Spark s = sparks[i];
                s.Age += dt;
                if (s.Age >= s.Life || s.Y > Height + 40) { sparks.RemoveAt(i); continue; }
                if (s.Inbound) { }
                else if (!s.Ember)
                {
                    s.VY += 980 * dt;
                    s.VX *= drag;
                    s.VY *= drag;
                }
                else s.VX += (float)Math.Sin((s.Age + i) * 1.7) * 8 * dt;
                s.X += s.VX * dt;
                s.Y += s.VY * dt;
            }
            if (sparks.Count > MaxSparks) sparks.RemoveRange(0, sparks.Count - MaxSparks);
            ripples.RemoveAll(r => t - r.Start > .6);
            if (t < IntroEnd + .4)
            {
                // The assembly HUD spans the whole stage, so repaint everything for these few seconds.
                Invalidate();
                dirty = ClientRectangle;
                return;
            }
            // Repaint only around the tile and the sparks: a full-window repaint every frame costs a whole core.
            float reach = logoPx * 1.75F;
            RectangleF area = new RectangleF(center.X - reach, center.Y - reach, reach * 2, reach * 2);
            foreach (Spark s in sparks)
            {
                float x2 = s.X - s.VX * .045F, y2 = s.Y - s.VY * .045F;
                area = RectangleF.Union(area, RectangleF.FromLTRB(Math.Min(s.X, x2) - 8, Math.Min(s.Y, y2) - 8, Math.Max(s.X, x2) + 8, Math.Max(s.Y, y2) + 8));
            }
            Rectangle next = Rectangle.Intersect(Rectangle.Round(area), ClientRectangle);
            Invalidate(Rectangle.Union(next, dirty));
            dirty = next;
        }

        private void Flash(double power) { flashAt = clock.Elapsed.TotalSeconds; flashPower = power; }

        // Sparks thrown off the tile: during spins from all around the edge, otherwise from the two lower corners.
        private void Emit(double amount, bool around)
        {
            emitDebt += amount;
            float half = logoPx * .5F * (float)zoom;
            while (emitDebt >= 1)
            {
                emitDebt--;
                if (around)
                {
                    double a = random.NextDouble() * Math.PI * 2;
                    float speed = (float)(140 + random.NextDouble() * 320);
                    sparks.Add(new Spark { X = center.X + (float)Math.Cos(a) * half * .8F, Y = center.Y + (float)Math.Sin(a) * half * .8F,
                        VX = (float)Math.Cos(a) * speed, VY = (float)Math.Sin(a) * speed - 120,
                        Life = (float)(.45 + random.NextDouble() * .6), Size = (float)(1.1 + random.NextDouble() * 1.3) });
                }
                else
                {
                    int side = random.Next(2) == 0 ? -1 : 1;
                    float speed = (float)(90 + random.NextDouble() * 300);
                    double a = -Math.PI / 2 + side * (.35 + random.NextDouble() * .9);
                    sparks.Add(new Spark { X = center.X + side * half * .78F, Y = center.Y + half * .86F,
                        VX = (float)Math.Cos(a) * speed, VY = (float)Math.Sin(a) * speed,
                        Life = (float)(.5 + random.NextDouble() * .8), Size = (float)(1 + random.NextDouble() * 1.4) });
                }
            }
        }

        private void BurstAt(float x, float y, int count, float power)
        {
            for (int i = 0; i < count; i++)
            {
                double a = random.NextDouble() * Math.PI * 2;
                float speed = (float)((200 + random.NextDouble() * 520) * power);
                sparks.Add(new Spark { X = x, Y = y, VX = (float)Math.Cos(a) * speed, VY = (float)Math.Sin(a) * speed - 90 * power,
                    Life = (float)(.35 + random.NextDouble() * .6), Size = (float)(1 + random.NextDouble() * 1.4) });
            }
        }

        private void Burst(int count, float power)
        {
            float half = logoPx * .5F;
            for (int i = 0; i < count; i++)
            {
                double a = random.NextDouble() * Math.PI * 2;
                float speed = (float)((260 + random.NextDouble() * 620) * power);
                sparks.Add(new Spark { X = center.X + (float)Math.Cos(a) * half * .6F, Y = center.Y + (float)Math.Sin(a) * half * .6F,
                    VX = (float)Math.Cos(a) * speed, VY = (float)Math.Sin(a) * speed - 160 * power,
                    Life = (float)(.55 + random.NextDouble() * .95), Size = (float)(1.2 + random.NextDouble() * 1.9) });
            }
        }

        protected override void OnPaintBackground(PaintEventArgs args) { }

        protected override void OnPaint(PaintEventArgs args)
        {
            if (Width < 10 || Height < 10) return;
            if (backdrop == null) BuildBackdrop();
            Graphics g = args.Graphics;
            g.CompositingQuality = CompositingQuality.HighSpeed;
            Rectangle clip = Rectangle.Intersect(args.ClipRectangle, ClientRectangle);
            g.DrawImage(backdrop, clip, clip, GraphicsUnit.Pixel);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            double now = clock.Elapsed.TotalSeconds;
            double build = animate ? now : 99;
            Prepare();
            PaintAura(g, now);
            if (build < Assemble + .6) PaintHud(g, build);
            PaintLogo(g, now, build);
            if (build < Assemble + .5) PaintWire(g, build);
            PaintSparks(g);
        }

        private void Prepare()
        {
            pct = Math.Cos(theta); pst = Math.Sin(theta); pcp = Math.Cos(phi); psp = Math.Sin(phi);
            pscale = logoPx / 200F * (float)zoom;
        }

        private PointF Project(float x, float y, float z)
        {
            double x1 = x * pct + z * pst, z1 = -x * pst + z * pct;
            double y2 = y * pcp - z1 * psp, z2 = y * psp + z1 * pcp;
            double s = Focal / (Focal - z2);
            return new PointF((float)(center.X + x1 * s * pscale), (float)(center.Y + y2 * s * pscale));
        }

        private static double Clamp01(double v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

        // How far the surface scan has revealed the solid tile (0 = wireframe only, 1 = solid).
        private static double ScanProgress(double build) { return Clamp01((build - 1.1) / .6); }

        private static RectangleF ScanRect(RectangleF box, double scan)
        {
            return new RectangleF(box.X - 60, box.Y - 30, box.Width + 120, (box.Height + 30) * (float)scan);
        }

        // Where a glyph piece is during assembly: 0 = not there yet, 1 = in place.
        private static double Flight(Shape shape, double build)
        {
            if (shape.Plate) return 1;
            return Clamp01((build - shape.Delay) / PieceTime);
        }

        private void PaintHud(Graphics g, double build)
        {
            float hf = (float)(build < Assemble ? 1 : 1 - (build - Assemble) / .6);
            if (hf <= 0) return;
            float boot = (float)EaseOutCubic(Clamp01(build / .7));
            float r1 = logoPx * .93F * boot, r2 = logoPx * 1.1F * boot;
            int a = (int)(255 * hf);
            using (var pen = new Pen(Color.FromArgb(a * 150 / 255, Glow), 1.6F))
                for (int i = 0; i < 4; i++)
                    if (r1 > 2) g.DrawArc(pen, center.X - r1, center.Y - r1, r1 * 2, r1 * 2, (float)(build * 70) + i * 90, 58);
            using (var pen = new Pen(Color.FromArgb(a * 80 / 255, 255, 255, 255), 1F))
                for (int i = 0; i < 3; i++)
                    if (r2 > 2) g.DrawArc(pen, center.X - r2, center.Y - r2, r2 * 2, r2 * 2, (float)(-build * 45) + i * 120, 92);
            using (var pen = new Pen(Color.FromArgb(a * 70 / 255, Glow), 1F))
            {
                double spin = build * .18;
                for (int i = 0; i < 60; i++)
                {
                    double ang = spin + i * Math.PI / 30;
                    float inner = r2 + 5, outer = r2 + (i % 5 == 0 ? 14 : 8);
                    float c = (float)Math.Cos(ang), s = (float)Math.Sin(ang);
                    g.DrawLine(pen, center.X + c * inner, center.Y + s * inner, center.X + c * outer, center.Y + s * outer);
                }
            }
            // Radar sweep.
            using (var pen = new Pen(Color.Transparent, 2F))
                for (int i = 0; i < 12; i++)
                {
                    double ang = build * 3.4 - i * .045;
                    pen.Color = Color.FromArgb((int)(110 * hf * (1 - i / 12F)), Glow);
                    g.DrawLine(pen, center.X, center.Y, center.X + (float)Math.Cos(ang) * r2, center.Y + (float)Math.Sin(ang) * r2);
                }
            // Corner brackets closing in.
            float half = logoPx * (2.1F - 1.28F * boot);
            using (var pen = new Pen(Color.FromArgb(a * 210 / 255, 255, 255, 255), 2F))
            {
                float l = logoPx * .16F;
                foreach (int sx in new[] { -1, 1 })
                    foreach (int sy in new[] { -1, 1 })
                    {
                        float x = center.X + sx * half, y = center.Y + sy * half;
                        g.DrawLine(pen, x, y, x - sx * l, y);
                        g.DrawLine(pen, x, y, x, y - sy * l);
                    }
            }
            // Status column (right) and a hex stream (left).
            float colX = center.X + half + 16, rowY = center.Y - half;
            using (var dim = new SolidBrush(Color.FromArgb(a * 120 / 255, 200, 202, 210)))
            using (var hot = new SolidBrush(Color.FromArgb(a, Glow)))
            using (var ok = new SolidBrush(Color.FromArgb(a, 255, 255, 255)))
            {
                for (int i = 0; i < HudItems.Length; i++)
                {
                    if (build < HudStart[i]) continue;
                    string name = HudItems[i];
                    int typed = Math.Min(name.Length, (int)((build - HudStart[i]) * 60));
                    float y = rowY + i * 17;
                    g.DrawString(name.Substring(0, typed).PadRight(12, typed == name.Length ? '.' : ' '), hudFont, dim, colX, y);
                    if (typed < name.Length) continue;
                    bool done = build >= HudEnd[i];
                    string value = done ? "OK" : ((int)(Clamp01((build - HudStart[i]) / (HudEnd[i] - HudStart[i])) * 100)).ToString("000") + "%";
                    g.DrawString(value, hudFont, done ? ok : hot, colX + 88, y);
                }
                using (var right = new StringFormat { Alignment = StringAlignment.Far })
                    for (int i = 0; i < 7; i++)
                    {
                        if (build < .2 + i * .08) continue;
                        string hex = "0x" + random.Next(0x1000000).ToString("X6") + " " + random.Next(256).ToString("X2");
                        g.DrawString(hex, hudFont, i % 3 == 0 ? hot : dim, center.X - half - 16, rowY + i * 17, right);
                    }
                // Header and progress bar above the top bracket.
                double progress = Clamp01(build / Assemble);
                float barY = center.Y - half - 12, barW = half * 2;
                string head = progress < 1 ? "7X // ASSEMBLING CORE  " + ((int)(progress * 100)).ToString("000") + "%" : "7X // CORE ONLINE";
                if (build >= 2.0 && build < 2.5 && random.Next(3) == 0) head = Scramble(head);
                g.DrawString(head, hudFontBig, progress < 1 ? ok : hot, center.X - half, barY - 22);
                using (var track = new SolidBrush(Color.FromArgb(a * 40 / 255, 255, 255, 255)))
                    g.FillRectangle(track, center.X - half, barY, barW, 2);
                g.FillRectangle(hot, center.X - half, barY, barW * (float)progress, 2);
            }
        }

        private string Scramble(string text)
        {
            const string glyphs = "#$%&@!?/\\<>[]{}01";
            char[] chars = text.ToCharArray();
            for (int i = 0; i < chars.Length; i++)
                if (chars[i] != ' ' && random.Next(4) == 0) chars[i] = glyphs[random.Next(glyphs.Length)];
            return new string(chars);
        }

        // Laser-traced wireframe of the tile, the surface scan line, the blueprint of each glyph, holo scanlines.
        private void PaintWire(Graphics g, double build)
        {
            float fo = (float)(build < Assemble ? 1 : 1 - (build - Assemble) / .5);
            laserOn = false;
            if (fo <= 0) return;
            PointF[] plate = shapes[0].Points;
            int n = plate.Length;
            PointF[] front = plate.Select(p => Project(p.X, p.Y, Thick)).ToArray();
            PointF[] back = plate.Select(p => Project(p.X, p.Y, -Thick)).ToArray();
            double w1 = Clamp01((build - .35) / 1.0), w2 = Clamp01((build - .55) / 1.0);
            int n1 = (int)(w1 * (n - 1)), n2 = (int)(w2 * (n - 1));
            using (var glow = new Pen(Color.FromArgb((int)(80 * fo), Glow), 6F) { LineJoin = LineJoin.Round, StartCap = LineCap.Round, EndCap = LineCap.Round })
            using (var core = new Pen(Color.FromArgb((int)(235 * fo), 255, 205, 210), 1.4F) { LineJoin = LineJoin.Round })
            using (var faint = new Pen(Color.FromArgb((int)(120 * fo), Glow), 1F))
            {
                if (n2 >= 1)
                {
                    PointF[] part = back.Take(n2 + 1).ToArray();
                    g.DrawLines(faint, part);
                }
                for (int k = 0; k < 12; k++)
                {
                    int idx = k * n / 12;
                    if (idx <= n2) g.DrawLine(faint, front[idx], back[idx]);
                }
                if (n1 >= 1)
                {
                    PointF[] part = front.Take(n1 + 1).ToArray();
                    g.DrawLines(glow, part);
                    g.DrawLines(core, part);
                }
            }
            if (w1 > 0 && w1 < 1)
            {
                laserOn = true;
                laserHead = front[n1];
                FillGlow(g, laserHead.X, laserHead.Y, 22, Color.FromArgb(220, 255, 240, 235));
                using (var brush = new SolidBrush(Color.White)) g.FillEllipse(brush, laserHead.X - 2.5F, laserHead.Y - 2.5F, 5, 5);
                if (w2 > 0 && w2 < 1) FillGlow(g, back[n2].X, back[n2].Y, 12, Color.FromArgb(160, Glow));
            }
            RectangleF box = Extent(front);
            // Blueprint outlines where each glyph will land.
            if (build > .9)
                using (var dash = new Pen(Color.Transparent, 1.2F) { DashStyle = DashStyle.Dash })
                    foreach (Shape shape in shapes)
                    {
                        if (shape.Plate || !shape.Front) continue;
                        double q = Flight(shape, build);
                        int alpha = (int)(150 * fo * (1 - q) * Clamp01((build - .9) / .3));
                        if (alpha <= 0) continue;
                        dash.Color = Color.FromArgb(alpha, 255, 255, 255);
                        g.DrawPolygon(dash, shape.Points.Select(p => Project(p.X, p.Y, Thick + Raise)).ToArray());
                    }
            // Surface scan line.
            double scan = ScanProgress(build);
            if (scan > 0 && scan < 1)
            {
                float y = ScanRect(box, scan).Bottom;
                using (var pen = new Pen(Color.FromArgb(70, Glow), 9F)) g.DrawLine(pen, box.Left - 30, y, box.Right + 30, y);
                using (var pen = new Pen(Color.FromArgb(240, 255, 235, 238), 1.6F)) g.DrawLine(pen, box.Left - 30, y, box.Right + 30, y);
            }
            // Holographic scanlines and, near the end, glitch ghosts.
            using (var line = new Pen(Color.FromArgb((int)(46 * fo), 0, 0, 0), 1F))
                for (float y = box.Top; y < box.Bottom; y += 3) g.DrawLine(line, box.Left, y, box.Right, y);
            float band = box.Top + (float)((build * .9) % 1.0) * box.Height;
            using (var pen = new Pen(Color.FromArgb((int)(40 * fo), 255, 255, 255), 5F)) g.DrawLine(pen, box.Left, band, box.Right, band);
            if (build > 2.0 && build < 2.5 && random.Next(3) == 0)
            {
                float shift = (float)(4 + random.NextDouble() * 9);
                using (var red = new Pen(Color.FromArgb(150, 255, 40, 70), 1.6F))
                    g.DrawPolygon(red, front.Select(p => new PointF(p.X + shift, p.Y)).ToArray());
                using (var white = new Pen(Color.FromArgb(110, 255, 255, 255), 1.2F))
                    g.DrawPolygon(white, front.Select(p => new PointF(p.X - shift * .7F, p.Y + 1)).ToArray());
                float tear = box.Top + (float)random.NextDouble() * box.Height;
                using (var brush = new SolidBrush(Color.FromArgb(90, Glow)))
                    g.FillRectangle(brush, box.Left - shift * 3, tear, box.Width + shift * 6, (float)(2 + random.NextDouble() * 5));
            }
        }

        private void PaintAura(Graphics g, double now)
        {
            if (now < Assemble && now > Assemble - .55)
            {
                float c = (float)((now - (Assemble - .55)) / .55);
                FillGlow(g, center.X, center.Y, logoPx * (.35F + .75F * c), Color.FromArgb((int)(150 * c * c), 255, 90, 110));
            }
            foreach (Ripple r in ripples)
            {
                double age = now - r.Start;
                if (age < 0 || age > .5) continue;
                float radius = 6 + (float)age * 110;
                using (var pen = new Pen(Color.FromArgb((int)(220 * (1 - age / .5)), 255, 210, 215), 1.6F))
                    g.DrawEllipse(pen, r.X - radius, r.Y - radius, radius * 2, radius * 2);
            }
            double since = now - flashAt;
            if (since >= 0 && since < 1.1)
            {
                float f = (float)Math.Exp(-since * 4.2) * (float)flashPower;
                FillGlow(g, center.X, center.Y, logoPx * (1.1F + (float)since * 1.6F), Color.FromArgb((int)(185 * f), 255, 236, 228));
                if (since < .75)
                {
                    float ring = logoPx * (.62F + (float)since * 3.4F);
                    int alpha = (int)(210 * (1 - since / .75) * flashPower);
                    using (var pen = new Pen(Color.FromArgb(alpha, Glow), 3.2F * (float)(1 - since / .75) + .8F))
                        g.DrawEllipse(pen, center.X - ring, center.Y - ring * .38F, ring * 2, ring * .76F);
                    using (var pen = new Pen(Color.FromArgb(alpha / 2, 255, 220, 200), 1.2F))
                        g.DrawEllipse(pen, center.X - ring * .82F, center.Y - ring * .82F, ring * 1.64F, ring * 1.64F);
                }
            }
        }

        private static void FillGlow(Graphics g, float x, float y, float r, Color color, float squash = 1F)
        {
            if (color.A <= 0 || r < 2) return;
            using (var path = new GraphicsPath())
            {
                path.AddEllipse(x - r, y - r * squash, r * 2, r * 2 * squash);
                using (var brush = new PathGradientBrush(path) { CenterColor = color, SurroundColors = new[] { Color.FromArgb(0, color) } })
                    g.FillPath(brush, path);
            }
        }

        private void PaintLogo(Graphics g, double now, double build)
        {
            double st = pst;
            double nz = pct * pcp;                     // how much the front face looks at the viewer
            double edge = Math.Sqrt(Math.Max(0, 1 - nz * nz));
            float scale = pscale;
            double scan = ScanProgress(build);
            if (scan <= 0 && build < PieceDelay[0]) return;

            var slices = new List<Slice>(220);
            foreach (Shape shape in shapes)
            {
                if (shape.Plate && scan <= 0) continue;
                double q = Flight(shape, build);
                if (q <= 0) continue;
                PointF[] local = shape.Points;
                float dz = 0;
                if (q < 1)
                {
                    // Flying in: turn about its own centre and slide from its start offset.
                    double e = EaseOutCubic(q), turn = shape.Turn * (1 - e), c = Math.Cos(turn), s = Math.Sin(turn);
                    float k = (float)(1 - e);
                    local = shape.Points.Select(p => new PointF(
                        (float)(shape.CX + (p.X - shape.CX) * c - (p.Y - shape.CY) * s) + shape.OX * k,
                        (float)(shape.CY + (p.X - shape.CX) * s + (p.Y - shape.CY) * c) + shape.OY * k)).ToArray();
                    dz = shape.OZ * k;
                }
                float sliceAlpha = (float)Math.Min(1, q * 3);
                int count = Math.Max(2, (int)Math.Ceiling((shape.Far - shape.Near) * scale * Math.Max(edge, q < 1 ? .4 : 0) / 1.05) + 1);
                for (int i = 0; i < count; i++)
                {
                    float z = shape.Near + (shape.Far - shape.Near) * i / (count - 1);
                    bool face = nz >= 0 ? i == count - 1 : i == 0;
                    slices.Add(new Slice { Shape = shape, Points = local, Z = z + dz, Alpha = sliceAlpha, Flight = (float)q,
                        Depth = (z + dz) * nz + (shape.Plate ? 0 : 1e-4), Face = face,
                        Shade = .55F + .45F * i / (count - 1) * (nz >= 0 ? 1 : 0) + (nz < 0 ? .45F * (1 - i / (float)(count - 1)) : 0) });
                }
            }
            slices.Sort((a, b) => a.Depth.CompareTo(b.Depth));

            // Light from the upper left: a face turned toward it is brighter.
            float light = (float)Math.Max(.45, Math.Min(1.12, .62 + .38 * Math.Abs(nz) - .22 * st * Math.Sign(nz == 0 ? 1 : nz)));
            RectangleF box = Extent(shapes[0].Points.Select(p => Project(p.X, p.Y, (float)(nz >= 0 ? Thick : -Thick))).ToArray());
            double sweep = ((now * .32) % 1.7) - .35 + st * .25;
            RectangleF reveal = ScanRect(box, scan);

            foreach (Slice slice in slices)
            {
                Shape shape = slice.Shape;
                int alpha = (int)(255 * fade * slice.Alpha);
                PointF[] points = new PointF[slice.Points.Length];
                for (int i = 0; i < points.Length; i++) points[i] = Project(slice.Points[i].X, slice.Points[i].Y, slice.Z);
                GraphicsState saved = null;
                if (shape.Plate && scan < 1)
                {
                    saved = g.Save();
                    g.SetClip(reveal, CombineMode.Intersect);
                }
                try { PaintSlice(g, slice, shape, points, alpha, light, nz, scale, box, sweep); }
                finally { if (saved != null) g.Restore(saved); }
                if (slice.Face && slice.Flight < 1)
                    using (var pen = new Pen(Color.FromArgb((int)(230 * (1 - slice.Flight)), Glow), 2F) { LineJoin = LineJoin.Round })
                        g.DrawPolygon(pen, points);
            }
        }

        private void PaintSlice(Graphics g, Slice slice, Shape shape, PointF[] points, int alpha, float light, double nz, float scale,
            RectangleF box, double sweep)
        {
            {
                if (!slice.Face)
                {
                    Color side = shape.Side;
                    if (shape.Plate && Math.Abs(slice.Z) < 2.6F) side = Color.FromArgb(214, 24, 60);  // glowing rim stripe
                    else if (shape.Plate && Math.Abs(Math.Abs(slice.Z) - Thick) < 1.2F) side = Color.FromArgb(92, 96, 108); // bevel
                    using (var brush = new SolidBrush(Color.FromArgb(alpha, Scale(side, slice.Shade * (.7F + .3F * light)))))
                        g.FillPolygon(brush, points);
                    return;
                }
                RectangleF bounds = Extent(points);
                if (shape.Cut)
                    using (var cut = new Pen(Color.FromArgb(alpha, 14, 15, 19), 7F * scale) { LineJoin = LineJoin.Round })
                        g.DrawPolygon(cut, points);
                if (bounds.Width < 1 || bounds.Height < 1)
                {
                    using (var brush = new SolidBrush(Color.FromArgb(alpha, Scale(shape.FaceTop, light)))) g.FillPolygon(brush, points);
                    return;
                }
                using (var brush = new LinearGradientBrush(new RectangleF(bounds.X, bounds.Y - 1, bounds.Width, bounds.Height + 2),
                    Color.FromArgb(alpha, Scale(shape.FaceTop, light)), Color.FromArgb(alpha, Scale(shape.FaceBottom, light)), 90F))
                    g.FillPolygon(brush, points);
                if (shape.Plate)
                {
                    using (var rim = new LinearGradientBrush(new RectangleF(bounds.X - 1, bounds.Y - 1, bounds.Width + 2, bounds.Height + 2),
                        Color.FromArgb((int)(210 * fade), Glow), Color.FromArgb((int)(40 * fade), 120, 124, 136), 55F))
                    using (var pen = new Pen(rim, 1.6F))
                        g.DrawPolygon(pen, points);
                }
                if (sweep > .05 && sweep < .95 && box.Width > 2 && box.Height > 2)
                {
                    float p = (float)sweep;
                    using (var gloss = new LinearGradientBrush(box, Color.Transparent, Color.Transparent, 35F))
                    {
                        int shine = (int)((shape.Plate ? 34 : 120) * Math.Abs(nz) * fade);
                        gloss.InterpolationColors = new ColorBlend(5)
                        {
                            Colors = new[] { Color.FromArgb(0, 255, 255, 255), Color.FromArgb(0, 255, 255, 255), Color.FromArgb(shine, 255, 255, 255),
                                Color.FromArgb(0, 255, 255, 255), Color.FromArgb(0, 255, 255, 255) },
                            Positions = new[] { 0F, p - .05F, p, p + .05F, 1F }
                        };
                        g.FillPolygon(gloss, points);
                    }
                }
            }
        }

        private static RectangleF Extent(PointF[] points)
        {
            float x0 = float.MaxValue, y0 = float.MaxValue, x1 = float.MinValue, y1 = float.MinValue;
            foreach (PointF p in points)
            {
                x0 = Math.Min(x0, p.X); y0 = Math.Min(y0, p.Y);
                x1 = Math.Max(x1, p.X); y1 = Math.Max(y1, p.Y);
            }
            return RectangleF.FromLTRB(x0, y0, x1, y1);
        }

        private static Color Scale(Color color, float factor)
        {
            return Color.FromArgb(Math.Min(255, (int)(color.R * factor)), Math.Min(255, (int)(color.G * factor)),
                Math.Min(255, (int)(color.B * factor)));
        }

        private void PaintSparks(Graphics g)
        {
            foreach (Spark s in sparks)
            {
                float f = s.Age / s.Life;
                if (s.Ember)
                {
                    int a = (int)(150 * Math.Sin(Math.PI * f) * (.6 + .4 * Math.Sin(s.Age * 9 + s.X)));
                    if (a <= 0) continue;
                    using (var brush = new SolidBrush(Color.FromArgb(a / 3, 255, 70, 90)))
                        g.FillEllipse(brush, s.X - s.Size * 2, s.Y - s.Size * 2, s.Size * 4, s.Size * 4);
                    using (var brush = new SolidBrush(Color.FromArgb(a, 255, 150, 130)))
                        g.FillEllipse(brush, s.X - s.Size / 2, s.Y - s.Size / 2, s.Size, s.Size);
                    continue;
                }
                Color hot = f < .18 ? Color.FromArgb(255, 252, 236) : f < .45 ? Color.FromArgb(255, 214, 120)
                    : f < .75 ? Color.FromArgb(255, 132, 54) : Color.FromArgb(226, 40, 58);
                int alpha = (int)(255 * (1 - f * f));
                float tail = .028F + .012F * (1 - f);
                float x2 = s.X - s.VX * tail, y2 = s.Y - s.VY * tail;
                sparkPen.Color = Color.FromArgb(alpha / 5, hot.R, (int)(hot.G * .6), (int)(hot.B * .5));
                sparkPen.Width = s.Size * 3.6F;
                g.DrawLine(sparkPen, s.X, s.Y, x2, y2);
                sparkPen.Color = Color.FromArgb(alpha, hot);
                sparkPen.Width = s.Size * (1 - f * .5F);
                g.DrawLine(sparkPen, s.X, s.Y, x2, y2);
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                timer.Dispose();
                sparkPen.Dispose();
                hudFont.Dispose();
                hudFontBig.Dispose();
                if (backdrop != null) backdrop.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}
