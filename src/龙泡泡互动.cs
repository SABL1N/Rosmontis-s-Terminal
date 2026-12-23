using System;
using System.Drawing;
using System.Drawing.Drawing2D;

// 使用模型局部坐标绘制配件，镜像、斜探、DPI 和原网格使用同一变换。
internal sealed partial class SpinePeek {
    static readonly Color Ink=Color.FromArgb(42,26,28);
    static Pen RoundPen(Color color,float w){
        return new Pen(color,w){StartCap=LineCap.Round,EndCap=LineCap.Round,LineJoin=LineJoin.Round};
    }
    static void Pillow(Graphics g,float t,float nap,float breath){
        float show=Window(t,0,.42f,3.85f,4.39f);
        if(show<.02f)return;
        var saved=g.Save();
        g.TranslateTransform(86+4*(1-show),43+breath*1.7f+16*(1-show));
        g.RotateTransform(-9+15*(1-show));
        g.ScaleTransform(show,show*(1-.05f*nap));
        using(var edge=RoundPen(Ink,3.3f))
        using(var pepper=new GraphicsPath())
        using(var green=new SolidBrush(Color.FromArgb(32,166,114)))
        using(var red=new SolidBrush(Color.FromArgb(234,42,42)))
        using(var shade=new SolidBrush(Color.FromArgb(183,27,34)))
        using(var shine=RoundPen(Color.FromArgb(255,154,107),3.3f)){
            pepper.AddBezier(-43,8,-17,10,-14,-24,13,-21);
            pepper.AddBezier(13,-21,37,-19,38,3,19,14);
            pepper.AddBezier(19,14,-1,27,-32,19,-43,8);
            pepper.CloseFigure();
            g.FillPath(red,pepper);
            var q=g.Save();
            g.SetClip(pepper);
            g.FillEllipse(shade,-38,12,75,16);g.Restore(q);
            g.DrawPath(edge,pepper);
            g.DrawBezier(shine,-6,-6,-2,-10,3,-13,9,-13);
            var stem=new PointF[]{new PointF(13,-1),new PointF(20,-11),new PointF(16,-20),new PointF(26,-16),new PointF(36,-23),new PointF(35,-15),new PointF(46,-17),new PointF(47,-11),new PointF(34,-9),new PointF(33,2),new PointF(25,-6)};
            g.FillPolygon(green,stem);g.DrawPolygon(edge,stem);
        }
        g.Restore(saved);
    }
    static void Face(Graphics g,float shut,float puff,float nap,float inhale){
        using(var pen=RoundPen(Ink,3.2f)){
            if(shut>.74f){
                if(puff>.45f){
                    g.DrawLines(pen,new PointF[]{new PointF(15,0),new PointF(34,8),new PointF(15,15)});
                    g.DrawLines(pen,new PointF[]{new PointF(80,0),new PointF(65,8),new PointF(79,15)});
                }else{
                    g.DrawBezier(pen,13,3,12,22,35,24,36,3);
                    g.DrawBezier(pen,62,2,62,22,80,21,81,2);
                }
            }
            if(puff>.26f){
                g.FillEllipse(Brushes.Maroon,44,17,17,15);
                g.DrawEllipse(pen,44,17,17,15);
            }
            int alpha=(int)(Math.Max(nap,Math.Max(inhale,puff))*220);
            if(alpha>2)using(var blush=RoundPen(Color.FromArgb(alpha,239,99,76),2.7f)){
                for(int i=0;i<3;i++)g.DrawLine(blush,8+i*5,18,6+i*5,23);
            }
        }
    }
    static void Dream(Graphics g,float t,float nap,bool top,float sign){
        for(int i=0;i<2;i++){
            float u=(t*.72f+i*.5f)%1;
            int a=(int)(255*nap*Math.Sin(Math.PI*u));
            if(a<3)continue;
            var prev=g.Save();
            g.TranslateTransform(sign*((top?76:33)+u*29+6*Wave(t,.98f)),top?64-u*37:-69-u*46);
            g.RotateTransform(13-24*u);
            using(var p=RoundPen(Color.FromArgb(a,67,45,51),3.6f))
            using(var halo=RoundPen(Color.FromArgb(a,255,250,237),6.3f)){
                float r=5+u*4;
                var z=new PointF[]{new PointF(-r,-r),new PointF(r,-r),new PointF(-r,r),new PointF(r,r)};
                g.DrawLines(halo,z);g.DrawLines(p,z);
            }
            g.Restore(prev);
        }
    }
    static void Flame(Graphics g,float t,float puff){
        float u=(t-1.01f)/.89f;
        if(u<=0||u>=1)return;
        float f=Window(u,0,.2f,.55f,1);
        if(f<.015f)return;
        var keep=g.Save();g.TranslateTransform(60+u*32,26-13*u*u);
        g.RotateTransform(-2-10*u+3*Wave(t,.17f));g.ScaleTransform(f,f);
        using(var edge=RoundPen(Ink,3))
        using(var shape=new GraphicsPath())
        using(var outer=new SolidBrush(Color.FromArgb(255,86,31)))
        using(var core=new SolidBrush(Color.FromArgb(255,219,77))){
            shape.AddBezier(0,0,20,-1,24,-26,48,-17);
            shape.AddLine(48,-17,40,-11);
            shape.AddBezier(40,-11,58,-14,63,-5,70,0);
            shape.AddBezier(70,0,60,10,50,12,42,9);
            shape.AddLine(42,9,51,16);
            shape.AddBezier(51,16,23,25,26,4,0,0);
            g.FillPath(outer,shape);g.DrawPath(edge,shape);
            g.FillClosedCurve(core,new PointF[]{new PointF(13,0),new PointF(39,-7),new PointF(33,-2),new PointF(54,0),new PointF(33,6)});
            for(int i=0;i<3;i++){
                float a=36+12*i,b=(i==1?1:-1)*(26+7*Wave(t+i,.29f));
                g.FillEllipse(core,a-3,b-3,7,7);g.DrawEllipse(edge,a-3,b-3,7,7);
            }
        }
        g.Restore(keep);
    }
}
