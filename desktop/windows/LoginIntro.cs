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
            internal bool Plate, Cut;
        }

        private sealed class Spark
        {
            internal float X, Y, VX, VY, Life, Age, Size;
            internal bool Ember;
        }

        private struct Slice
        {
            internal Shape Shape;
            internal float Z;
            internal double Depth;
            internal bool Face;
            internal float Shade;
        }

        private const float Thick = 13F;     // half the tile thickness (the tile is 200 units wide)
        private const float Raise = 7F;      // how far the glyphs stand out of each face
        private const double Focal = 560;
        private const double IntroEnd = 1.75;
        private const double SpinLength = 1.45;
        private const int MaxSparks = 520;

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
        private double theta, phi, zoom = 1, fade = 1, emitDebt, emberDebt;
        private bool landed;
        private Rectangle dirty;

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
            if (t < IntroEnd)
            {
                double p = t / IntroEnd, e = EaseOutCubic(p);
                theta = -4 * Math.PI * (1 - e);
                phi = .55 * (1 - e) + .06;
                zoom = .08 + .92 * e;
                fade = Math.Min(1, p * 2.6);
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
                if (!s.Ember)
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
            PaintAura(g, now);
            PaintLogo(g, now);
            PaintSparks(g);
        }

        private void PaintAura(Graphics g, double now)
        {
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

        private void PaintLogo(Graphics g, double now)
        {
            double ct = Math.Cos(theta), st = Math.Sin(theta), cp = Math.Cos(phi), sp = Math.Sin(phi);
            double nz = ct * cp;                       // how much the front face looks at the viewer
            double edge = Math.Sqrt(Math.Max(0, 1 - nz * nz));
            float scale = logoPx / 200F * (float)zoom;
            Func<float, float, float, PointF> project = (x, y, z) =>
            {
                double x1 = x * ct + z * st, z1 = -x * st + z * ct;
                double y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
                double s = Focal / (Focal - z2);
                return new PointF((float)(center.X + x1 * s * scale), (float)(center.Y + y2 * s * scale));
            };

            var slices = new List<Slice>(220);
            foreach (Shape shape in shapes)
            {
                int count = Math.Max(2, (int)Math.Ceiling((shape.Far - shape.Near) * scale * edge / 1.05) + 1);
                for (int i = 0; i < count; i++)
                {
                    float z = shape.Near + (shape.Far - shape.Near) * i / (count - 1);
                    bool face = nz >= 0 ? i == count - 1 : i == 0;
                    slices.Add(new Slice { Shape = shape, Z = z, Depth = z * nz + (shape.Plate ? 0 : 1e-4), Face = face,
                        Shade = .55F + .45F * i / (count - 1) * (nz >= 0 ? 1 : 0) + (nz < 0 ? .45F * (1 - i / (float)(count - 1)) : 0) });
                }
            }
            slices.Sort((a, b) => a.Depth.CompareTo(b.Depth));

            // Light from the upper left: a face turned toward it is brighter.
            float light = (float)Math.Max(.45, Math.Min(1.12, .62 + .38 * Math.Abs(nz) - .22 * st * Math.Sign(nz == 0 ? 1 : nz)));
            RectangleF box = Extent(shapes[0].Points.Select(p => project(p.X, p.Y, (float)(nz >= 0 ? Thick : -Thick))).ToArray());
            double sweep = ((now * .32) % 1.7) - .35 + st * .25;

            int alpha = (int)(255 * fade);
            foreach (Slice slice in slices)
            {
                Shape shape = slice.Shape;
                PointF[] points = new PointF[shape.Points.Length];
                for (int i = 0; i < points.Length; i++) points[i] = project(shape.Points[i].X, shape.Points[i].Y, slice.Z);
                if (!slice.Face)
                {
                    Color side = shape.Side;
                    if (shape.Plate && Math.Abs(slice.Z) < 2.6F) side = Color.FromArgb(214, 24, 60);  // glowing rim stripe
                    else if (shape.Plate && Math.Abs(Math.Abs(slice.Z) - Thick) < 1.2F) side = Color.FromArgb(92, 96, 108); // bevel
                    using (var brush = new SolidBrush(Color.FromArgb(alpha, Scale(side, slice.Shade * (.7F + .3F * light)))))
                        g.FillPolygon(brush, points);
                    continue;
                }
                RectangleF bounds = Extent(points);
                if (shape.Cut)
                    using (var cut = new Pen(Color.FromArgb(alpha, 14, 15, 19), 7F * scale) { LineJoin = LineJoin.Round })
                        g.DrawPolygon(cut, points);
                if (bounds.Width < 1 || bounds.Height < 1)
                {
                    using (var brush = new SolidBrush(Color.FromArgb(alpha, Scale(shape.FaceTop, light)))) g.FillPolygon(brush, points);
                    continue;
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
                if (backdrop != null) backdrop.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}
