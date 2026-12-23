param(
  [Parameter(Mandatory = $true)][string]$LinkImage,
  [Parameter(Mandatory = $true)][string]$SkylineImage
)

# Rebuild the map's silhouette overlays and transparent status icons.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$drawingReferences = @(
  [System.Drawing.Bitmap].Assembly.Location
  [System.Drawing.Color].Assembly.Location
  [System.Object].Assembly.Location
  [System.Runtime.GCSettings].Assembly.Location
  (Join-Path $PSHOME 'ref/System.Runtime.dll')
  (Join-Path $PSHOME 'ref/System.IO.FileSystem.dll')
  (Join-Path $PSHOME 'System.Private.Windows.GdiPlus.dll')
  (Join-Path $PSHOME 'System.Private.Windows.Core.dll')
)
Add-Type -ReferencedAssemblies $drawingReferences -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;

public static class SolarMapArt {
  public static void Build(string mapPath, string linkPath, string skylinePath, string output) {
    Directory.CreateDirectory(output);
    int[,] planets = {
      {870,438,38,46,46}, {450,290,42,50,50}, {672,102,53,61,61},
      {912,230,53,61,61}, {328,493,61,69,69}, {445,667,67,75,75},
      {1138,375,66,74,74}, {213,206,74,120,92}, {1205,560,64,72,72}
    };
    using (var map = new Bitmap(mapPath)) {
      if (map.Width != 1344 || map.Height != 756) throw new Exception("Unexpected map dimensions.");
      for (int p = 0; p < 9; p++) {
        int cx=planets[p,0], cy=planets[p,1], radius=planets[p,2];
        int hw=planets[p,3], hh=planets[p,4];
        using (var patch = new Bitmap(hw*2, hh*2, PixelFormat.Format32bppArgb)) {
          for (int y=0; y<hh*2; y++) for (int x=0; x<hw*2; x++) {
            double dx=x-hw, dy=y-hh;
            double distance=Math.Sqrt(dx*dx+dy*dy)-radius;
            if (p==7) {
              double a=-37*Math.PI/180, u=dx*Math.Cos(a)+dy*Math.Sin(a), v=-dx*Math.Sin(a)+dy*Math.Cos(a);
              double ring=(Math.Sqrt(u*u/(112*112.0)+v*v/(35*35.0))-1)*35;
              distance=Math.Min(distance,ring);
            }
            if (distance>=5) continue;
            int alpha=(int)(255*Math.Min(1,Math.Max(0,(5-distance)/4)));
            Color c=map.GetPixel(cx+x-hw,cy+y-hh);
            double light=(c.R*0.2126+c.G*0.7152+c.B*0.0722);
            patch.SetPixel(x,y,Color.FromArgb(alpha,(int)(10+light*.09),(int)(20+light*.10),(int)(35+light*.12)));
          }
          patch.Save(Path.Combine(output,"solar-silhouette-"+(p+1)+".png"),ImageFormat.Png);
        }
      }
    }
    using (var source = new Bitmap(linkPath))
    using (var icon = new Bitmap(96,96,PixelFormat.Format32bppArgb)) {
      for (int y=0;y<96;y++) for (int x=0;x<96;x++) {
        int sx=(int)(source.Width*(.22+.56*x/96.0)), sy=(int)(source.Height*(.22+.56*y/96.0));
        Color c=source.GetPixel(sx,sy);
        int alpha=(int)(255*Math.Max(0,Math.Min(1,(235-(c.R+c.G+c.B)/3.0)/180)));
        icon.SetPixel(x,y,Color.FromArgb(alpha,173,232,255));
      }
      icon.Save(Path.Combine(output,"solar-link-icon.png"),ImageFormat.Png);
    }
    using (var source = new Bitmap(skylinePath))
    using (var icon = new Bitmap(160,124,PixelFormat.Format32bppArgb)) {
      for (int y=0;y<124;y++) for (int x=0;x<160;x++) {
        int sx=(int)(source.Width*(.095+.81*x/160.0)), sy=(int)(source.Height*(.195+.61*y/124.0));
        Color c=source.GetPixel(sx,sy);
        int max=Math.Max(c.R,Math.Max(c.G,c.B));
        int alpha=(int)(255*Math.Max(0,Math.Min(1,(max-16)/15.0)));
        icon.SetPixel(x,y,Color.FromArgb(alpha,c.R,c.G,c.B));
      }
      icon.Save(Path.Combine(output,"solar-skyline-icon.png"),ImageFormat.Png);
    }
  }
}
'@
[SolarMapArt]::Build(
  (Resolve-Path 'src/assets/solar-system-map.png').Path,
  (Resolve-Path -LiteralPath $LinkImage).Path,
  (Resolve-Path -LiteralPath $SkylineImage).Path,
  (Resolve-Path 'src/assets').Path
)
