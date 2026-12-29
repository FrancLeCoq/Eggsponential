// ═══════════════════════════════════════════════════════════
// PUPPET — Anime les personnages à partir de leur image unique.
//
// Chaque dessin est posé sur un maillage relié à des "os" (corps, tête, queue,
// aile, panier, pattes articulées) décrits dans puppet_rigs.js, puis déformé par
// la carte graphique (WebGL). Un seul contexte WebGL sert pour tout le jeu.
// Sans WebGL, la même animation est rejouée en simplifié sur l'image d'origine.
//
//   var a=Puppet.attach(img)            anime une <img> déjà dans la page
//   var d=Puppet.create('…/chantal.png') <div> prêt à insérer, d.actor = l'acteur
//   a.setState('sad'); a.play('peck'); a.walk(px); a.look(-1)
//   a.setMood(true)                     le visage devient triste, quelle que soit l'attitude :
//                                       paupières, sourcils et bec déformés en direct, larmes qui coulent
//   a.lookAt(x,y,2)                     tourne la tête vers un point (-1..1) pendant 2 secondes
//   Puppet.setLight(l)                  lumière du moment, calculée par weather.js
//
// Le volume vient de assets/relief/<image>.jpg (tools/relief.py) ; sans ce fichier, le dessin reste plat.
//
// Un nouveau dessin sans gréement dans puppet_rigs.js s'affiche normalement, juste immobile.
//
// Repris du Tamagotchi de Francis. Ajouts propres à Eggsponential :
//   a.kick(x,y)      élan bref (-1..1) dans le sens du glissement ; se superpose au geste en cours
//   cluck, dance, no, proud, brace    gestes de jeu
//   relief:'…'       dans un gréement : partage le relief d'un autre dessin (Francis doré)
//   .plein-air       un acteur placé dans cet élément reçoit la lumière du ciel (setLight)
// ═══════════════════════════════════════════════════════════
var Puppet=(function(){
    var TAU=Math.PI*2;
    // Emplacements des os envoyés à la carte graphique
    var BODY=0,HEAD=1,TAIL=2,WING=3,PROP=4,LEG=5,NB=17;

    function clamp(v,a,b){return v<a?a:(v>b?b:v);}
    function ss(a,b,x){var t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);}
    function rnd(a,b){return a+Math.random()*(b-a);}
    function fract(x){return x-Math.floor(x);}
    // Monte de 0 à 1, tient, puis redescend
    function hold(u,a,b){return ss(0,a,u)*(1-ss(b,1,u));}
    function wob(t,s){return Math.sin(t+s)*.6+Math.sin(t*1.73+s*2.1)*.4;}

    // ═══ RESSORT — donne du poids : retard, dépassement, retour ═══
    function Spring(freq,damp){this.x=0;this.v=0;this.w=freq*TAU;this.d=damp;}
    Spring.prototype.step=function(target,dt){
        var n=Math.max(1,Math.ceil(dt/.012)),h=dt/n;
        for(var i=0;i<n;i++){this.v+=(this.w*this.w*(target-this.x)-2*this.d*this.w*this.v)*h;this.x+=this.v*h;}
        return this.x;
    };

    // ═══════════════════════════════════════════════════════
    //  GRÉEMENT — transforme les données en maillage pondéré
    // ═══════════════════════════════════════════════════════
    function hemAt(hem,x){
        if(x<=hem[0][0])return hem[0][1];
        for(var i=1;i<hem.length;i++)if(x<=hem[i][0]){
            var a=hem[i-1],b=hem[i];return a[1]+(b[1]-a[1])*((x-a[0])/((b[0]-a[0])||1));
        }
        return hem[hem.length-1][1];
    }

    function weights(r,x,y){
        var lim=1;
        if(r.split){var bx=r.split[0]+(r.split[2]-r.split[0])*ss(r.split[1]-12,r.split[1]+12,y);lim=ss(bx-11,bx+6,x);if(r.split[3])lim=Math.max(lim,ss(r.split[3]+10,r.split[3]-10,y));}
        var head=r.neck?ss(r.neck[2],r.neck[3],y)*lim:0,tail=0,wing=0,prop=0,d;
        if(r.tail){
            tail=ss(0,r.tail[4],(x-r.tail[0])*r.tail[2]+(y-r.tail[1])*r.tail[3]);
            if(r.split)tail*=1-lim;
            if(r.tailY)tail*=ss(r.tailY[0]-10,r.tailY[0]+5,y)*ss(r.tailY[1]+10,r.tailY[1]-5,y);
        }
        if(r.wing){
            d=Math.sqrt(Math.pow((x-r.wing[0])/r.wing[2],2)+Math.pow((y-r.wing[1])/r.wing[3],2));
            wing=(1-ss(.6,1.2,d))*ss(.1,.85,Math.sqrt(Math.pow(x-r.wing[4],2)+Math.pow(y-r.wing[5],2))/(r.wing[2]+r.wing[3]));
        }
        if(r.basket){var bb=y<430?150+(y-400)*.5:165-(y-430)*.2;prop=ss(352,392,y)*ss(bb+8,bb-12,r.left?r.w-x:x);}
        if(r.gun){ // le bras part de l'épaule, le fusil est tenu au bout
            var up=285-Math.max(0,200-x),low=402-Math.max(0,x-180)*.9,arm=ss(up,up+20,y)*ss(low,low-16,y);tail=ss(195,180,x)*(1-arm)+ss(202,146,x)*arm;wing=ss(286,212,x)*arm*(1-tail);head*=1-tail;
        }
        var f=0;
        if(r.face){d=Math.sqrt(Math.pow(x-r.face[0],2)+Math.pow(y-r.face[1],2))/r.face[2];f=(1-ss(0,1,d))*head;}
        var wave=tail*tail;
        if(r.kind==='ghost')wave=ss(260,570,y)*ss(4,80,x-(75+(y-115)*.417))+ss(290,430,y)*ss(150,90,x);
        if(r.gun)wave=0;
        head*=1-prop;tail*=(1-head)*(1-prop);wing*=(1-head)*(1-tail*.6)*(1-prop);
        return {w:[[BODY,Math.max(0,1-head-tail-wing-prop)],[HEAD,head],[TAIL,tail],[WING,wing],[PROP,prop]],face:f,wave:wave};
    }

    // Profondeur (en pixels du dessin) lue dans assets/relief : 0 au bord, maximum au milieu du ventre
    function depthAt(r,x,y){
        var d=r.deep;if(!d)return 0;
        var i=clamp(Math.round(x/r.w*d.w),0,d.w-1),j=clamp(Math.round(y/r.h*d.h),0,d.h-1);
        return d.v[j*d.w+i]/255*150*r.u;
    }
    // ── La vue de face ──
    // Le dessin est de trois quarts. Pour chaque point, front() dit de combien il se déplace quand le personnage nous
    // regarde en face : la tête et le corps se recentrent sur l'axe, le regard glisse au milieu, l'aile file sur le côté,
    // la queue (ou le fusil) passe derrière, le panier devant, les pattes se rangent côte à côte.
    // Le demi-tour passe par là : il pivote, il ne s'aplatit plus.
    function profile(r){
        var n=64,L=[],R=[],j,x,y,q,o=r.solid,top=r.box[1],bot=r.box[3],low=r.hem.reduce(function(a,b){return b[1]>a[1]?b:a;}),hip=Math.min(hemAt(r.hem,r.px),low[1]-1);
        function on(x,y){if(y>=hemAt(r.hem,x))return false;var i=Math.round(x/r.w*o.w),k=Math.round(y/r.h*o.h);return i>=0&&i<o.w&&k>=0&&k<o.h&&o.v[k*o.w+i]>110;}
        // ce qui dépasse du corps ne compte pas dans sa largeur : queue, bras et fusil, panier
        function mine(x,y){var w=weights(r,x,y).w;return w[2][1]<.3&&w[4][1]<.3&&!(r.gun&&w[3][1]>.3);}
        var quad=r.kind==='quad';if(quad)r.chest=(r.legs[1].a[0]+r.legs[3].a[0])/2+8;
        for(j=0;j<n;j++){
            y=top+(bot-top)*(j+.5)/n;q=ss(r.face[1]+r.face[2]*.5,hip-20*r.u,y);x=y<hip?r.face[0]+(r.px-r.face[0])*q:low[0];
            var a=x,b=x;if(on(x,y)){while(on(a-2,y)&&mine(a-2,y))a-=2;while(on(b+2,y)&&mine(b+2,y))b+=2;}
            if(quad){a=r.w;b=0;for(x=0;x<r.w;x+=3)if(on(x,y)&&weights(r,x,y).w[1][1]>.5){a=Math.min(a,x);b=Math.max(b,x);}} // la tête d'un renard, d'une oreille à l'autre
            L.push(b-a>30*r.u&&!(quad&&(a>r.face[0]-190||b<r.face[0]+95))?a:null);R.push(b); // au-dessus des oreilles : même largeur qu'en dessous
        }
        for(j=1;j<n;j++)if(L[j]===null){L[j]=L[j-1];R[j]=R[j-1];}
        for(j=n-2;j>=0;j--)if(L[j]===null||L[j]===undefined){L[j]=L[j+1];R[j]=R[j+1];}
        function soft(v){for(var t=0;t<3;t++)v=v.map(function(c,i){return (v[Math.max(0,i-1)]+2*c+v[Math.min(n-1,i+1)])/4;});return v;}
        r.side=[soft(L),soft(R)];r.look=0;
        var E=r.eyes[1]?[(r.eyes[0][0]+r.eyes[1][0])/2,(r.eyes[0][1]+r.eyes[1][1])/2]:r.face;
        if(E){var e=edges(r,E[1]),s=(E[0]-e[0])/e[1];r.look=clamp(s/(1-s*s),0,.45);}
    }
    // Milieu et demi-largeur du corps (sans la queue) à cette hauteur
    function edges(r,y){
        var S=r.side,n=S[0].length,t=clamp((y-r.box[1])/(r.box[3]-r.box[1])*n-.5,0,n-1.001),i=t|0,f=t-i,a=S[0][i]+(S[0][i+1]-S[0][i])*f,b=S[1][i]+(S[1][i+1]-S[1][i])*f;
        return [(a+b)/2,Math.max(10,(b-a)/2)];
    }
    function front(r,x,y,leg){
        if(!r.side)return [0,0];
        var c=r.w/2;
        if(leg!==undefined&&leg>=0){
            var q4=r.legs.length===4,g=r.legs[leg],o=r.legs[q4?(leg+2)%4:1-leg]||g,gap=(g.a[0]-o.a[0])*(q4?(leg%2?.62:.4):.4),foot=ss(g.a[1]-30*r.u,g.a[1]+8*r.u,y);
            return [c+gap+(x-g.a[0]-13*r.u*foot)*(q4?.6+.2*foot:1-.3*foot)-x,(o.a[1]-g.a[1])/2-(q4&&leg%2===0?16*r.u:0)];
        }
        var k=weights(r,x,y),h=k.w[1][1],t=ss(.3,.85,k.w[2][1]),e=edges(r,y),s=(x-e[0])/e[1],b,to,q;
        if(s<-1)s+=(-1-s)*1.35*(1-h); // ce qui dépasse derrière se replie dans le dos
        b=Math.max(0,1-s*s);
        var tw=r.kind==='bird'?.3:.14,pr=k.w[4][1];
        to=c+(s-(tw+(r.look-tw)*h)*b)*e[1]*(.95+.05*h);
        if(r.chest&&h<1){s=(x-r.chest)/80;if(s<-1)s=-1-(s+1)*.35;q=ss(.45,1,h);to=(c+s*80)*(1-q)+to*q;} // un renard de face : on ne voit que son poitrail
        if(t)to+=(c+(x-(r.gun?r.gun.hand[0]:r.tail[0]))*(r.gun?.5:.12)-to)*t;
        if(pr)to+=(c+(x-r.basket[0])*.92-to)*pr;
        return [to-x,0];
    }
    function buildMesh(r){
        var V=[],I=[],n=0;
        function vert(x,y,w,f,wv,hd,leg){
            w=w.slice().sort(function(a,b){return b[1]-a[1];});
            while(w.length<4)w.push([0,0]);
            var s=w[0][1]+w[1][1]+w[2][1]+w[3][1];
            V.push(x,y,w[0][0],w[1][0],w[2][0],w[3][0],w[0][1]/s,w[1][1]/s,w[2][1]/s,w[3][1]/s,f,wv,r.gun&&x<195?0:depthAt(r,x,y),hd||0);
            var d=front(r,x,y,leg);V.push(d[0],d[1]);
            return n++;
        }
        function grid(cols,rows,first){
            for(var i=0;i<cols-1;i++)for(var j=0;j<rows-1;j++){
                var a=first+i*rows+j,b=a+rows;I.push(a,b,a+1,a+1,b,b+1);
            }
        }
        // Quadrupède : le dessin de la patte se prolonge dans le corps, la cuisse suit donc le mouvement
        function thighs(w,x,y){
            for(var l=0;l<r.legs.length;l++){
                var g=r.legs[l],t=g.r[2],f=ss(t[1]-22,t[1]+2,x)*ss(t[2]+22,t[2]-2,x)*ss(g.h-85,g.h-6,y);
                if(f<=0)continue;
                for(var m=0;m<w.length;m++)w[m][1]*=1-f;
                w.push([LEG+l*3,f]);
            }
        }
        // Pattes d'abord (la plus lointaine en premier) : le corps passe devant et cache la jointure
        for(var l=r.legs.length-1;l>=0;l--){
            var g=r.legs[l],ky=g.k[1],ay=g.a[1],sp=Math.max(12,ay-ky),R=[],q;
            for(q=0;q<g.r.length;q++){
                R.push(g.r[q]);
                if(g.r[q+1])R.push([(g.r[q][0]+g.r[q+1][0])/2,(g.r[q][1]+g.r[q+1][1])/2,(g.r[q][2]+g.r[q+1][2])/2]);
            }
            var first=n,C=4;
            for(var c=0;c<C;c++)for(q=0;q<R.length;q++){
                var y=R[q][0],up=1-ss(ky-.2*sp,ky+.35*sp,y),ft=ss(ay-.5*sp,ay+.15*sp,y),b=LEG+l*3;
                vert(R[q][1]+(R[q][2]-R[q][1])*c/(C-1),y,[[b,up],[b+1,Math.max(0,1-up-ft)],[b+2,ft]],0,0,0,l);
            }
            grid(C,R.length,first);
        }
        // Corps : colonnes calées sur chaque point du bord bas
        var xs=[],x0=r.box[0]-3,x1=r.box[2]+3,i;
        for(i=0;i<=30;i++)xs.push(x0+(x1-x0)*i/30);
        for(i=0;i<r.hem.length;i++)if(r.hem[i][0]>x0&&r.hem[i][0]<x1)xs.push(r.hem[i][0]);
        xs.sort(function(a,b){return a-b;});
        var cols=[xs[0]];for(i=1;i<xs.length;i++)if(xs[i]-cols[cols.length-1]>.4)cols.push(xs[i]);
        var ROWS=34,start=n,top=r.box[1]-3;
        for(i=0;i<cols.length;i++){
            var hy=hemAt(r.hem,cols[i]);
            for(var j=0;j<ROWS;j++){
                var yy=top+(hy-top)*j/(ROWS-1),k=weights(r,cols[i],yy);
                if(r.kind==='quad')thighs(k.w,cols[i],yy);
                vert(cols[i],yy,k.w,k.face,k.wave,k.w[1][1]);
            }
        }
        grid(cols.length,ROWS,start);
        return {v:new Float32Array(V),i:new Uint16Array(I)};
    }

    // Personnage dessiné tourné vers la gauche : on retourne tout, le moteur ne connaît que la droite
    function mirror(d){
        var r={},k,W=d.w;for(k in d)r[k]=d[k];
        function px(a){return a&&[W-a[0]].concat(a.slice(1));}
        r.box=[W-d.box[2],d.box[1],W-d.box[0],d.box[3]];
        r.hem=d.hem.map(px).reverse();
        r.legs=d.legs.map(function(g){return {h:g.h,a:px(g.a),r:g.r.map(function(q){return [q[0],W-q[2],W-q[1]];})};});
        r.neck=px(d.neck);r.face=px(d.face);r.basket=px(d.basket);r.eyes=d.eyes.map(px);
        if(d.tail){r.tail=px(d.tail);r.tail[2]*=-1;}
        return r;
    }

    var rigs={};
    function getRig(name){
        if(rigs[name])return rigs[name];
        var d=(typeof PUPPET_RIGS!=='undefined')?PUPPET_RIGS[name]:null;if(!d)return null;
        if(d.left)d=mirror(d);
        var r={name:name,ready:false,mesh:null,tex:null},k;for(k in d)r[k]=d[k];
        r.u=(r.box[3]-r.box[1])/530; // taille relative : les amplitudes sont pensées pour 530 px de haut
        var human=r.kind==='biped',hx=0,hy=0,g,i;
        r.gy=r.box[3]-4;
        for(i=0;i<r.legs.length;i++){
            g=r.legs[i];r.legs[i]=g={h:g.h,a:g.a,r:g.r};
            var top=g.r[2],mx=(top[1]+top[2])/2,long=human&&g.a[1]-g.h>60;
            g.k=long?[(mx+g.a[0])/2,(g.h+g.a[1])/2]:[mx,g.h+3];
            g.hip=[mx,g.h-(human?40:55)*r.u];
            hx+=mx/r.legs.length;hy+=g.h/r.legs.length;
        }
        if(!r.legs.length){hx=(r.box[0]+r.box[2])/2;hy=r.box[3]*.6;}
        r.px=hx;r.py=hy; // pivot du bassin
        if(r.gun)r.gun={shoulder:[245,335],hand:[115,330]};
        r.stride=(r.stride||(r.kind==='quad'?66:(human?66:98)))*(r.stride?1:r.u);
        r.view=[r.w/2-(r.w/2+165*r.u),r.box[1]-150*r.u,r.w/2+(r.w/2+165*r.u),r.box[3]+22*r.u];
        // Zone affichée : la vue, plus la place de l'ombre portée
        r.frame=[r.view[0]-90*r.u,r.view[1],r.view[2]+90*r.u,r.box[3]+(r.legs.length?210:22)*r.u];
        var wait=2,got=function(){if(--wait===0&&r.img.naturalWidth)r.ready=true;};
        r.img=new Image();r.img.onload=got;
        r.rel=new Image();r.rel.onload=got;r.rel.onerror=function(){r.rel=null;got();}; // sans relief : le dessin reste plat
        r.img.src=r.src;r.rel.src='assets/relief/'+(r.relief||name)+'.jpg';
        return rigs[name]=r;
    }
    function rigName(src){return (src||'').split('/').pop().replace(/\.(png|webp).*$/,'');}

    // ═══════════════════════════════════════════════════════
    //  POSE → OS
    // ═══════════════════════════════════════════════════════
    var B=new Float32Array(NB*6);
    function put(i,px,py,tx,ty,rot,sx,sy){
        var c=Math.cos(rot),s=Math.sin(rot),a=c*sx,b=-s*sy,d=s*sx,e=c*sy,o=i*6;
        B[o]=a;B[o+1]=b;B[o+2]=tx-a*px-b*py;B[o+3]=d;B[o+4]=e;B[o+5]=ty-d*px-e*py;
    }
    // Os de patte : tourne et s'étire uniquement dans sa longueur
    function putSeg(i,ax,ay,bx,by,cx,cy,dx,dy){
        var l=Math.sqrt((bx-ax)*(bx-ax)+(by-ay)*(by-ay))||1,m=Math.sqrt((dx-cx)*(dx-cx)+(dy-cy)*(dy-cy))||1;
        var c=(bx-ax)/l,s=(by-ay)/l,C=(dx-cx)/m,S=(dy-cy)/m,q=m/l,o=i*6;
        var a=C*q*c+S*s,b=C*q*s-S*c,d=S*q*c-C*s,e=S*q*s+C*c;
        B[o]=a;B[o+1]=b;B[o+2]=cx-a*ax-b*ay;B[o+3]=d;B[o+4]=e;B[o+5]=cy-d*ax-e*ay;
    }
    function apX(i,x,y){return B[i*6]*x+B[i*6+1]*y+B[i*6+2];}
    function apY(i,x,y){return B[i*6+3]*x+B[i*6+4]*y+B[i*6+5];}

    function solve(r,p){
        var u=r.u,i;
        put(BODY,r.px,r.py,r.px+p.bx*u,r.py+p.by*u,p.br,p.bsx,p.bsy);
        for(i=1;i<NB;i++){for(var j=0;j<6;j++)B[i*6+j]=B[j];}
        if(r.neck)put(HEAD,r.neck[0],r.neck[1],apX(BODY,r.neck[0],r.neck[1])+p.hx*u,apY(BODY,r.neck[0],r.neck[1])+p.hy*u,p.br*.55+p.hr,1,1);
        if(r.gun){
            var S=r.gun.shoulder,G=r.gun.hand;put(WING,S[0],S[1],apX(BODY,S[0],S[1]),apY(BODY,S[0],S[1]),p.br*.5+p.wr,1,1);
            put(TAIL,G[0],G[1],apX(WING,G[0],G[1]),apY(WING,G[0],G[1]),p.gr+p.br*.3,1,1);
        }
        else if(r.tail)put(TAIL,r.tail[0],r.tail[1],apX(BODY,r.tail[0],r.tail[1]),apY(BODY,r.tail[0],r.tail[1]),p.br+p.tr,1,1);
        if(r.wing)put(WING,r.wing[4],r.wing[5],apX(BODY,r.wing[4],r.wing[5]),apY(BODY,r.wing[4],r.wing[5]),p.br+p.wr,1+p.ws,1+p.ws);
        if(r.basket)put(PROP,r.basket[0],r.basket[1],apX(BODY,r.basket[0],r.basket[1]),apY(BODY,r.basket[0],r.basket[1]),p.br*.3+p.cr,1,1);
        for(i=0;i<r.legs.length;i++){
            var g=r.legs[i],f=p.feet[i],b=LEG+i*3;
            var hx=apX(BODY,g.hip[0],g.hip[1]),hy=apY(BODY,g.hip[0],g.hip[1]),ax=g.a[0]+f.x*u,ay=g.a[1]+f.y*u;
            var L1=Math.sqrt(Math.pow(g.k[0]-g.hip[0],2)+Math.pow(g.k[1]-g.hip[1],2)),L2=Math.sqrt(Math.pow(g.a[0]-g.k[0],2)+Math.pow(g.a[1]-g.k[1],2));
            var dx=ax-hx,dy=ay-hy,d=Math.sqrt(dx*dx+dy*dy)||1,kx,ky;dx/=d;dy/=d;
            if(d>=(L1+L2)*.998){kx=hx+dx*d*L1/(L1+L2);ky=hy+dy*d*L1/(L1+L2);}
            else{
                var m=clamp((L1*L1-L2*L2+d*d)/(2*d),-L1,L1),h=Math.sqrt(Math.max(0,L1*L1-m*m))*(r.kind==='biped'?-.6:.62);
                m=m*.6+d*L1/(L1+L2)*.4;
                kx=hx+dx*m-dy*h;ky=hy+dy*m+dx*h;
            }
            putSeg(b,g.hip[0],g.hip[1],g.k[0],g.k[1],hx,hy,kx,ky);
            putSeg(b+1,g.k[0],g.k[1],g.a[0],g.a[1],kx,ky,ax,ay);
            put(b+2,g.a[0],g.a[1],ax,ay,f.r,1,1);
        }
    }

    // ═══════════════════════════════════════════════════════
    //  MOUVEMENTS
    //  Angles en radians, positif = vers l'avant. Distances pour un corps de 530 px.
    //  b=corps, h=tête, f=visage (rotation 3/4), t=queue, w=aile, c=pièce
    //  yb, yh : le corps, la tête pivotent dans l'espace (positif = vers l'avant)   ph : la tête se lève (-) ou se baisse (+)
    //  lid : -1 œil ouvert … .8 fermé
    // ═══════════════════════════════════════════════════════
    // Demi-tour d'un oiseau : face va de 1 (droite) à -1 (gauche). T dit à quel point il est de face, pour le corps et pour la tête,
    // qui nous regarde un peu plus tôt et un peu plus longtemps. mix : fondu entre les deux profils, au moment où ils se confondent
    function spin(a){var e=Math.sin(Math.abs(a.face)*Math.PI/2);return {b:1-e,h:1-Math.pow(e,1.7),mix:Math.max(0,.5-e*2.2)};}
    function solid(r){return !dead&&!!r.side;}
    // De quoi il a l'air en ce moment : null hors demi-tour
    function turningOf(a){return solid(a.rig)&&a.face*a.face<1?spin(a):null;}
    // Les autres (renard, silhouette sans relief) : la largeur se resserre
    function turnW(a){var f=a.face;return (f<0?-1:1)*(solid(a.rig)?1:Math.max(.44,Math.abs(f)));}
    function newPose(){return {yb:0,yh:0,ph:0,bx:0,by:0,br:0,bsx:1,bsy:1,hx:0,hy:0,hr:0,fx:0,fy:0,tr:0,wr:0,ws:0,cr:0,lid:-1,jump:0,gx:0,gy:0,gr:0,feet:[{x:0,y:0,r:0},{x:0,y:0,r:0},{x:0,y:0,r:0},{x:0,y:0,r:0}]};}
    function resetPose(p){
        p.bx=p.by=p.br=p.hx=p.hy=p.hr=p.fx=p.fy=p.tr=p.wr=p.ws=p.cr=p.jump=p.gx=p.gy=p.gr=p.yb=p.yh=p.ph=0;p.bsx=p.bsy=1;p.lid=-1;
        for(var i=0;i<4;i++)p.feet[i].x=p.feet[i].y=p.feet[i].r=0;
    }
    function lidTo(p,v,w){p.lid=Math.max(p.lid,-1+(v+1)*w);}

    // États : durent tant qu'on ne change pas ; w = fondu 0→1
    var STATES={
        idle:function(){},
        sad:function(p,t,w){
            var s=ss(.55,1,Math.sin(t*.9)); // gros soupir de temps en temps
            p.hr+=w*(.11+.03*s);p.hy+=w*(11+7*s);p.hx+=w*4;p.br+=w*.03;p.by+=w*(5+4*s);p.bsy-=w*.012*s;p.tr-=w*.17;
        },
        sick:function(p,t,w){
            var sh=ss(.3,.8,Math.sin(t*1.1))*Math.sin(t*52);
            p.br+=w*(.03*Math.sin(t*1.6)+.007*sh);p.bx+=w*(5*Math.sin(t*1.6)+1.3*sh);p.hr+=w*(.1+.04*Math.sin(t*1.6-.7));p.hy+=w*9;p.by+=w*7;p.tr-=w*.15;lidTo(p,-.1,w);
        },
        sleeping:function(p,t,w){
            var b=Math.sin(t*1.25);
            p.by+=w*(36-2.5*b);p.bsy+=w*.02*b;p.bsx+=w*(.03+.012*b);p.hr+=w*(.17-.02*b);p.hy+=w*(12-3*b);p.hx+=w*5;p.tr-=w*.12;lidTo(p,.82,w);
        },
        eating:function(p,t,w){p.hr-=w*.12;p.hy-=w*4;p.tr+=w*.05*Math.sin(t*6);p.by+=w*2;},
        reading:function(p,t,w){
            var l=fract(t*.32);                      // lit la ligne puis revient au début
            var x=l<.86?-1+2*l/.86:1-2*ss(.86,1,l);
            p.hr-=w*(.13-.02*x);p.fx+=w*6*x;p.fy-=w*2;p.hy-=w*3;p.hx+=w*5;lidTo(p,-.62,w);
        },
        shower:function(p,t,w){p.hr-=w*(.07+.03*Math.sin(t*2.1));p.wr+=w*(.1+.1*Math.sin(t*4.3));p.ws+=w*.02;p.br+=w*.018*Math.sin(t*2.1);lidTo(p,.8,w);},
        brushing:function(p,t,w){var g=ss(-.2,.3,Math.sin(t*1.8));p.hr+=w*(.045*Math.sin(t*17)*g-.04);p.fx+=w*4*Math.sin(t*17)*g;lidTo(p,-.25,w);},
        cuddle:function(p,t,w){
            var s=Math.sin(t*1.7);
            p.br+=w*(.055+.035*s);p.hr+=w*(.08+.05*Math.sin(t*1.7-.6));p.hx+=w*(8+4*s);p.bx+=w*5*s;p.wr+=w*.06*s;p.tr+=w*.06*Math.sin(t*5);lidTo(p,ss(-.75,-.35,Math.sin(t*.83))*1.7-.9,w);
        },
        // Renard à l'affût : ventre bas, tête en avant, bout de la queue nerveux
        stalk:function(p,t,w){p.by+=w*15;p.bsy-=w*.03;p.br+=w*.03;p.hy+=w*22;p.hx+=w*13;p.hr+=w*.04;p.tr-=w*(.2+.07*Math.sin(t*4.2));lidTo(p,-.5,w);},
        // Chasseur : bras levé, canon vers le ciel, il surveille le terrain
        aim:function(p,t,w){
            p.wr+=w*(.86+.02*Math.sin(t*2.3));p.gr+=w*(-.02+.015*Math.sin(t*1.9));p.br-=w*.05;p.bx-=w*4;p.by+=w*6;p.hr-=w*.05;p.hy-=w*3;p.yb+=w*.1;
        },
        // …ou l'arme prête, en travers, genoux fléchis
        guard:function(p,t,w){p.wr+=w*(.26+.02*Math.sin(t*2));p.gr+=w*(-.42+.02*Math.sin(t*1.7));p.by+=w*9;p.br+=w*.04;p.hx+=w*4;},
        scared:function(p,t,w){p.bx+=w*1.6*Math.sin(t*61);p.br-=w*(.035-.005*Math.sin(t*47));p.by+=w*13;p.hy+=w*8;p.wr+=w*(.05+.04*Math.sin(t*40));p.tr+=w*(.12+.03*Math.sin(t*50));}
    };

    // Gestes : jouent une fois ; u va de 0 à 1, s = secondes écoulées
    var GESTURES={
        peck:{d:2,f:function(p,u){
            var e=hold(u,.2,.8),q=fract(clamp((u-.2)/.6,0,.999)*3),tap=(u>.2&&u<.8)?(q<.3?ss(0,.3,q):1-ss(.3,.8,q)):0;
            p.br+=e*(.3+.12*tap);p.by+=e*(14+9*tap);p.bx-=e*10;p.hr+=e*(.2+.15*tap);p.hx+=e*(5+6*tap);p.hy+=e*(17+19*tap);p.tr+=e*.1;lidTo(p,-.2,e*tap);
        }},
        bite:{d:.95,f:function(p,u){
            var a=ss(0,.12,u)*(1-ss(.14,.34,u)),c=u>.3?Math.pow(Math.sin((u-.3)/.7*Math.PI*3),2)*(1-ss(.85,1,u)):0;
            p.hr+=-.16*a+.055*c;p.hx+=16*a;p.hy+=-10*a+5*c;p.by-=4*a;p.fy+=3*c;lidTo(p,.2,a);
        }},
        shake:{d:1.05,f:function(p,u,s){
            var e=hold(u,.12,.7),o=Math.sin(s*TAU*8.5);
            p.br+=.055*o*e;p.hr-=.11*Math.sin(s*TAU*8.5-1)*e;p.bsx+=.045*e;p.wr+=.16*e*(1+o)*.5;p.ws+=.05*e;p.tr+=.17*Math.sin(s*TAU*8.5-1.6)*e;lidTo(p,.75,e);
        }},
        stretch:{d:2.3,f:function(p,u){
            var e=hold(u,.35,.7);p.by-=13*e;p.bsy+=.045*e;p.bsx-=.015*e;p.hy-=17*e;p.hr-=.17*e;p.wr+=.5*e;p.ws+=.06*e;p.tr+=.22*e;p.br-=.03*e;lidTo(p,.8,e);
        }},
        flap:{d:1.1,f:function(p,u,s){
            var e=hold(u,.15,.8),o=.5-.5*Math.cos(s*TAU*7);p.wr+=1.05*o*e;p.ws+=.12*o*e;p.by-=(9+5*o)*e;p.hy-=6*e;p.hr-=.05*e;p.tr+=.12*e;
        }},
        crow:{d:2.7,f:function(p,u,s){
            var a=ss(0,.13,u)*(1-ss(.14,.26,u)),e=ss(.15,.3,u)*(1-ss(.78,1,u)),v=Math.sin(s*TAU*6)*ss(.3,.4,u)*(1-ss(.7,.78,u));
            p.by+=12*a-12*e;p.hr+=.13*a-.25*e+.016*v;p.hy+=10*a-24*e;p.br+=.04*a-.09*e;p.bsx+=.04*e+.006*v;p.wr+=.1*a+.16*e;p.tr+=.2*e;lidTo(p,.8,Math.max(a,e));
        }},
        scratch:{d:2.4,f:function(p,u,s,a){
            var e=hold(u,.12,.7),n=clamp((u-.1)/.5,0,.999)*3,q=fract(n),on=(u>.1&&u<.6)?1:0,f=p.feet[1];
            // la patte part devant, gratte le sol vers l'arrière, puis revient en l'air
            f.x+=on*(q<.45?34-78*ss(0,.45,q):-44+78*ss(.45,1,q));f.y-=on*(q<.45?2:26*Math.sin((q-.45)/.55*Math.PI));f.r+=on*(q<.45?.12:.35*Math.sin((q-.45)/.55*Math.PI));
            if(on&&u<.16)f.x*=ss(.1,.16,u);
            p.bx-=9*e;p.br+=.05*e-.03*on*Math.cos(q*TAU);p.by+=5*e;
            var l=ss(.6,.72,u)*(1-ss(.9,1,u));p.hr+=.3*l;p.hy+=24*l;p.hx+=10*l;p.br+=.12*l;
        }},
        tilt:{d:1.7,f:function(p,u,s,a){var e=ss(0,.09,u)*(1-ss(.86,.95,u));p.hr+=.17*a.gSide*e;p.hx+=5*a.gSide*e;p.fx+=5*a.gSide*e;p.hy-=4*e;}},
        joy:{d:1.7,f:function(p,u,s){
            // trois petits sauts : on se tasse, on saute, on amortit
            var n=u*3,q=fract(n),h=1-.22*Math.floor(n),j=q>.24&&q<.8?Math.sin((q-.24)/.56*Math.PI):0;
            var c=(q<.24?Math.sin(q/.24*Math.PI):(q>.8?Math.sin((q-.8)/.2*Math.PI):0));
            p.jump+=58*j*h;p.by+=15*c;p.bsy-=.055*c-.03*j;p.bsx+=.045*c-.015*j;p.wr+=(.5+.45*Math.sin(s*TAU*7))*j;p.ws+=.08*j;p.hr+=.06*c-.08*j;p.tr+=.14*j-.08*c;
            for(var i=0;i<4;i++){p.feet[i].r+=.4*j;p.feet[i].y-=8*j;}
            lidTo(p,.7,ss(0,.1,u)*(1-ss(.85,1,u))*j);
        }},
        wince:{d:.8,f:function(p,u,s){var e=ss(0,.08,u)*(1-ss(.25,1,u));p.hr-=.1*e;p.by+=9*e;p.bx-=9*e;p.br-=.05*e;p.bx+=1.6*Math.sin(s*70)*e;p.wr+=.2*e;lidTo(p,.8,e);}},
        // Renard : se tapit, se dandine de l'arrière-train, bondit, se reçoit (le bond va de u=.42 à u=.84)
        pounce:{d:1.25,f:function(p,u,s){
            var c=ss(0,.12,u)*(1-ss(.38,.44,u)),q=clamp((u-.42)/.42,0,1),j=Math.sin(q*Math.PI),l=ss(.82,.88,u)*(1-ss(.9,1,u));
            p.by+=20*c+16*l;p.bsy-=.05*c+.05*l-.03*j;p.bx+=c*(-9+3.5*Math.sin(s*34));p.hy+=16*c;p.hx+=8*c+10*j;p.hr+=.05*c;p.tr+=c*.16*Math.sin(s*17)-.2*j;
            p.jump+=92*j;p.br+=j?(-.3+.62*q)*ss(0,.12,q)*(1-ss(.9,1,q)):0;p.bsx+=.06*j;
            for(var i=0;i<4;i++){var fr=i%2;p.feet[i].x+=j*(fr?24:-24);p.feet[i].y-=j*(fr?12:2);p.feet[i].r+=j*(fr?-.3:.6);}
        }},
        startle:{d:.5,f:function(p,u){var j=Math.sin(clamp((u-.12)/.7,0,1)*Math.PI),c=ss(0,.1,u)*(1-ss(.12,.3,u));p.jump+=44*j;p.by+=9*c;p.hr-=.16*j;p.hy-=8*j;p.br-=.07*j;p.tr+=.35*j;}},
        // Chasseur : coup de semonce (recul encaissé par le bras, puis tout le corps), freinage après la course, guet, joie
        shot:{d:.95,f:function(p,u,s){
            var k=ss(.03,.1,u)*(1-ss(.14,.6,u)),b=ss(.05,.17,u)*(1-ss(.2,.8,u)),z=Math.sin(s*30)*b;
            p.wr-=.3*k;p.gr-=.24*k-.05*z;p.by+=17*b;p.bx-=9*b;p.br-=.1*b;p.bsy-=.03*b;p.hr-=.1*k-.07*b;p.hy+=8*b;p.yb-=.12*b;lidTo(p,.8,ss(0,.04,u)*(1-ss(.18,.34,u)));
        }},
        skid:{d:.8,f:function(p,u){
            var e=ss(0,.16,u)*(1-ss(.42,.95,u)),b=ss(.45,.65,u)*(1-ss(.7,1,u));
            p.br-=.2*e-.05*b;p.bx-=16*e;p.by+=15*e+7*b;p.hr+=.12*e;p.wr+=.14*e;p.gr-=.04*e;
            p.feet[0].x+=30*e;p.feet[0].r-=.22*e;p.feet[1].x+=14*e;
        }},
        scan:{d:2.6,f:function(p,u,s,a){
            var e=hold(u,.12,.88),q=a.gSide*(ss(.1,.26,u)-2*ss(.42,.62,u)+ss(.82,.95,u));
            p.yh+=(q>0?.17:.34)*q;p.yb+=.13*q;p.hx+=7*q;p.fx+=7*q;p.hr+=.035*q;p.br+=.03*q;p.by+=5*e;p.hy-=4*e;p.ph-=.06*e;
        }},
        cheer:{d:2.1,f:function(p,u,s){
            var e=hold(u,.14,.8),o=.5-.5*Math.cos(clamp((u-.14)/.62,0,1)*TAU*2);
            p.wr+=(.5+.5*o)*e;p.gr-=(.12+.12*o)*e;p.jump+=16*o*e;p.by-=6*o*e;p.bsy+=.02*o*e;p.hr-=.07*o*e;p.hy-=5*o*e;p.br-=.03*e;
            for(var i=0;i<2;i++){p.feet[i].r+=.22*o*e;p.feet[i].y-=5*o*e;}
            lidTo(p,.7,e*o*.6);
        }},
        // Eggsponential : petit gloussement content, danse de combo, « non non », fierté, il se tasse avant le chant
        cluck:{d:.62,f:function(p,u,s){
            var o=Math.pow(Math.sin(clamp(u,0,1)*TAU),2)*(1-.3*u);p.hr-=.12*o;p.hy-=9*o;p.hx+=6*o;p.by-=5*o;p.bsy+=.025*o;p.wr+=.42*o;p.tr+=.16*o;p.ph-=.06*o;lidTo(p,.45,o*.7);
        }},
        dance:{d:2.1,f:function(p,u,s){
            var e=hold(u,.1,.86),q=Math.sin(s*TAU*1.9),b=Math.abs(Math.cos(s*TAU*1.9)),i=q>0?0:1;
            p.br+=.12*q*e;p.bx+=13*q*e;p.hr-=.2*q*e;p.hy-=(4+6*b)*e;p.by-=7*b*e;p.bsy+=.025*b*e;p.wr+=(.55+.4*Math.sin(s*TAU*3.8))*e;p.ws+=.06*e;p.tr+=.26*Math.sin(s*TAU*1.9-.9)*e;
            p.feet[i].y-=24*Math.abs(q)*e;p.feet[i].r+=.28*Math.abs(q)*e;p.jump+=9*b*e;lidTo(p,.7,e*ss(.55,.95,Math.abs(q)));
        }},
        no:{d:.75,f:function(p,u,s){var e=hold(u,.14,.7),o=Math.sin(s*TAU*4.4);p.yh+=.2*o*e;p.fx+=9*o*e;p.hr+=.035*o*e;p.br-=.03*o*e;p.by+=4*e;lidTo(p,-.1,e);}},
        proud:{d:1.9,f:function(p,u,s){
            var e=hold(u,.18,.8);p.by-=9*e;p.bsy+=.035*e;p.bsx+=.03*e;p.hr-=.16*e;p.hy-=15*e;p.br-=.07*e;p.wr+=.24*e;p.tr+=(.24+.05*Math.sin(s*9))*e;lidTo(p,.55,e*ss(.3,.4,u)*(1-ss(.62,.72,u)));
        }},
        nod:{d:1.3,f:function(p,u){var o=Math.pow(Math.sin(clamp(u,0,1)*TAU),2)*(1-.35*u);p.hr+=.13*o;p.hy+=9*o;p.ph+=.14*o;p.br+=.03*o;lidTo(p,.7,o*.8);}},
        // Météo : il frissonne, éternue, lève le nez vers le ciel
        shiver:{d:1.9,f:function(p,u,s){var e=hold(u,.15,.75),o=Math.sin(s*TAU*13);p.bx+=1.9*o*e;p.br+=.008*o*e;p.by+=9*e;p.bsx+=.04*e;p.bsy-=.02*e;p.hy+=11*e;p.hx-=4*e;p.hr+=.05*e+.012*Math.sin(s*TAU*13-1)*e;p.wr+=.09*e;p.tr-=.1*e;lidTo(p,-.1,e);}},
        sneeze:{d:1.7,f:function(p,u,s){
            var a=ss(0,.42,u)*(1-ss(.46,.52,u)),j=ss(0,.1,fract(u*7))*a*.12,b=ss(.47,.53,u)*(1-ss(.6,.95,u));
            p.hr-=(.24+j)*a;p.hy-=9*a;p.ph-=.16*a;p.br-=.05*a;p.hr+=.42*b;p.hy+=26*b;p.hx+=17*b;p.br+=.13*b;p.by+=10*b;p.wr+=.35*b;p.tr+=.35*b;p.ph+=.12*b;lidTo(p,.95,Math.max(ss(.25,.42,u)*(1-ss(.5,.55,u)),b));
        }},
        lookup:{d:3.2,f:function(p,u,s,a){var e=hold(u,.14,.82),q=Math.sin(s*1.7)*a.gSide;p.hr-=(.13-.03*q)*e;p.ph-=.2*e;p.yh+=.12*q*e;p.hy-=6*e;p.hx+=3*q*e;p.fy-=6*e;p.fx+=3*q*e;p.br-=.02*e;p.tr+=.05*e;lidTo(p,-.98,e*.6);}},
        wave:{d:2.2,f:function(p,u,s){var e=hold(u,.15,.8);p.hr+=.06*Math.sin(s*5.5)*e;p.br+=.025*Math.sin(s*5.5-.5)*e;p.by-=5*Math.abs(Math.sin(s*5.5))*e;lidTo(p,.55,e*ss(.3,.4,u)*(1-ss(.6,.7,u)));}}
    };

    // Un pied sur un pas complet : appui (recule avec le sol) puis lancer (décolle, avance, se repose)
    function stepFoot(f,ph,S,lift,duty,w,cx,heel){
        ph=fract(ph);var x,y,r;
        if(ph<duty){var s=ph/duty;x=S*(.5-s);r=heel*ss(.7,1,s);y=-r*34;}
        else{
            var q=(ph-duty)/(1-duty);x=S*(ss(0,1,q)-.5);
            var k=heel*(1-ss(0,.3,q));
            r=k+heel*1.5*Math.sin(Math.PI*clamp(q/.75,0,1))-.16*ss(.6,.85,q)*(1-ss(.88,1,q));
            y=-k*34-lift*Math.sin(Math.PI*Math.pow(q,.85));
        }
        f.x+=w*(x+cx);f.y+=w*y;f.r+=w*r;
    }

    function walkPose(p,a,r,w){
        var ph=a.phase,c=ph*TAU,S=a.stepLen/r.u,i,L=r.legs.length;
        if(r.kind==='quad'){
            // Trot : pattes en diagonale. Galop : les arrière poussent ensemble, vol étendu, les avant reçoivent.
            var g=ss(4,7.5,a.speed/(r.stride*1.9)),e=1-g,z=ss(8,14,a.speed/(r.stride*1.9)),trot=[0,.5,.5,0],gal=[0,.52,.1,.6];
            for(i=0;i<L;i++)stepFoot(p.feet[i],ph+trot[i]*e+gal[i]*g+(i%2?.06*e:0),S*(1+.2*g),20+8*g+(i%2?26:4)*z,.45-.1*g-.05*z,w,z*(i%2?6:9)*Math.cos(c-.42*TAU),.3-.1*z);
            var fly=Math.cos(c-.42*TAU),nose=-Math.sin(c-.05*TAU); // fly : 1 en pleine extension ; nose : <0 museau levé ; z : ventre à terre, à toute allure
            p.by+=w*(5-10*e*Math.abs(Math.sin(c)));p.jump+=w*g*(30+34*z)*Math.pow(.5+.5*fly,1.5);
            p.br+=w*(e*.05*Math.sin(2*c+.6)+g*(.13+.08*z)*nose);p.bsx+=w*g*(.05+.06*z)*fly;p.bsy-=w*g*(.03+.03*z)*fly;
            p.hr-=w*(e*.045*Math.sin(2*c+.2)+g*.07*nose);p.hy+=w*(e*4*Math.sin(2*c)+g*7+z*(9-7*fly));p.hx+=w*(g*5*fly+z*(8+6*fly));
            p.tr+=w*(-.25-.12*g-.22*z+e*.12*Math.sin(2*c-.8)+g*.2*Math.sin(c-.3*TAU));
            return;
        }
        var mid=0;for(i=0;i<L;i++)mid+=r.legs[i].a[0]/L;
        var human=r.kind==='biped';
        var R=a.run||0;
        for(i=0;i<L;i++)stepFoot(p.feet[i],ph+i*.5,S,human?14+44*R:26,.6-.2*R,w,(mid-r.legs[i].a[0])/r.u*(human?.12+.5*R:.3),human?.2+.35*R:.3);
        var small=r.stride<80?1.7:1; // le poussin se dandine davantage
        p.by+=w*(6+4.5*Math.cos(2*c));
        p.br+=w*((human?.015:.04)+.02*small*Math.sin(c));
        p.bx+=w*4*small*Math.sin(c);
        p.tr+=w*.05*Math.sin(2*c+1);p.wr+=w*.04*Math.sin(2*c);
        if(human){
            p.hr-=w*(.012*Math.sin(c)+.08*R);
            if(R){p.br+=w*R*(.15+.03*Math.sin(2*c));p.by-=w*R*5;p.jump+=w*R*16*Math.pow(Math.abs(Math.sin(c+.35)),1.5);p.yb+=w*R*.1*Math.sin(c);}
            // le fusil quitte le sol ; en courant il le tient canon vers l'arrière et son bras bat la mesure
            if(r.gun){p.wr+=w*(.16+.05*Math.cos(2*c)+R*(.05+.15*Math.sin(c)));p.gr+=w*(-.06+.03*Math.sin(c)-R*(.5-.08*Math.sin(c)));}
            return;
        }
        // Démarche d'oiseau : la tête reste sur place pendant que le corps avance, puis se projette
        var q=fract(2*ph+.12),b=q<.66?1-2*q/.66:-1+2*ss(.66,1,q);
        p.hx+=w*12*b;p.hy-=w*2.5*b;p.hr+=w*.03*(b-.3);
    }

    // ═══════════════════════════════════════════════════════
    //  ACTEUR — un personnage vivant
    // ═══════════════════════════════════════════════════════
    function Actor(name){
        this.rig=getRig(name);this.next=null;
        this.t=rnd(0,50);this.seed=rnd(0,TAU);this.pose=newPose();
        this.state='idle';this.mix={idle:1};this.gest=null;
        this.facing=1;this.face=1;
        this.dist=0;this.speed=0;this.walkW=0;this.phase=Math.random();this.stepLen=60;
        this.auto=false;this.nextGest=rnd(2,6);this.tempo=1;
        this.sac={hr:0,fx:0,fy:0,hx:0,hy:0};this.nextSac=0;
        this.blink=1;this.nextBlink=rnd(.5,4);
        this.talkT=0;this.mover=null;
        this.sad=0;this.mood=0;this.quiv=0;this.tears=[];this.nextTear=rnd(.3,.9);this.eye=0;this.helmet=false;this.dome=0;this.floaty=false;this.gazeT=this.gazeX=this.gazeY=0; // chagrin voulu, chagrin affiché, sanglot, larmes
        var human=this.rig&&(this.rig.kind==='biped'||this.rig.kind==='ghost');
        // Oiseau : la tête bouge par à-coups vifs. Humain : mouvements amples et doux.
        this.sp={hr:new Spring(human?.9:3.8,.85),fx:new Spring(human?1:4.2,.9),fy:new Spring(human?1:4.2,.9),hx:new Spring(human?.9:3.8,.85),hy:new Spring(human?.9:3.8,.85),
            lx:new Spring(human?.9:1.9,.8),ly:new Spring(human?.9:2.2,.85),tail:new Spring(2.1,.32),tailY:new Spring(2.4,.3),prop:new Spring(1.5,.16),squash:new Spring(3.6,.26),wave:new Spring(1,1),kx:new Spring(2.7,.3),ky:new Spring(3.1,.32)};
        this.wave=0;this.slow=human;
    }
    Actor.prototype={
        setSrc:function(src){
            var n=rigName(src);this.next=null;if(this.rig&&this.rig.name===n)return;
            var r=getRig(n);if(r)this.next=r; // l'ancien dessin reste affiché tant que le nouveau charge
            else this.rig=null;               // dessin sans gréement : l'image d'origine s'affiche telle quelle
        },
        setState:function(s){if(STATES[s])this.state=s;},
        // Regarde vers un point : x vers la droite de l'écran, y vers le bas, de -1 à 1. Sans argument, il reprend sa vie.
        lookAt:function(x,y,secs){if(x===undefined){this.gazeT=0;return;}this.gazeX=clamp(x,-1,1);this.gazeY=clamp(y,-1,1);this.gazeT=secs||1.5;},
        setMood:function(sad){this.sad=sad?1:0;}, // le visage devient triste (ou se console) en douceur
        play:function(g){
            var G=GESTURES[g];if(!G)return;
            this.gest={g:G,t:0,name:g,d:G.d/(this.tempo||1)};this.gSide=Math.random()<.5?-1:1;
        },
        busy:function(){return !!this.gest;},
        look:function(dir){this.facing=dir<0?-1:1;},
        walk:function(px){this.dist+=Math.abs(px);}, // distance parcourue, en pixels de l'image
        talk:function(sec){this.talkT=sec||1.4;},
        // Position du bec par rapport au centre de l'image, en pixels CSS
        mouth:function(){
            var r=this.rig,c=r&&r.beak,k=this.k||0;if(!c)return {x:0,y:0};
            return {x:(c[0]-r.w/2)*k*this.facing,y:(c[1]-r.h/2)*k};
        },
        // Où est un point du dessin une fois le personnage en mouvement : fractions de la largeur et de la hauteur de l'image
        at:function(x,y){
            var r=this.rig,q;if(!r||!r.ready)return [x/(r?r.w:1),y/(r?r.h:1)];
            solve(r,this.pose);turning=turningOf(this);q=place(r,this.pose,x,y);turning=null;
            return [.5+(q[0]/r.w-.5)*turnW(this),(q[1]-this.pose.jump*r.u)/r.h];
        },
        // Élan : le ressort part d'un coup et revient tout seul, sans interrompre le geste en cours
        kick:function(x,y){this.sp.kx.v+=x*13;this.sp.ky.v+=y*15;this.nextSac=.25;},
        poke:function(){this.sp.squash.v+=2.1;this.blink=0;this.nextSac=0;},
        // Fait marcher l'élément du DOM el de x0 à x1 (px écran), puis appelle done
        stroll:function(el,x0,x1,speed,done){
            this.mover={el:el,x:x0,to:x1,v:0,max:speed,done:done};
            el.style.transform='translateX('+x0+'px)';
            if(x1!==x0)this.look(x1-x0);
        },
        _stepMover:function(dt){
            var m=this.mover,left=Math.abs(m.to-m.x),dir=m.to<m.x?-1:1;
            // accélère au départ, ralentit à l'approche
            var want=Math.min(m.max,Math.sqrt(2*m.max*1.6*left)+4);
            if(this.face!==this.facing)want*=Math.max(.1,this.face*dir); // il se tourne d'abord
            m.v+=clamp(want-m.v,-m.max*4*dt,m.max*2.6*dt);
            var d=Math.min(left,m.v*dt);m.x+=dir*d;
            m.el.style.transform='translateX('+m.x.toFixed(2)+'px)';
            this.walk(d/(this.k||.3));
            if(left-d<.3){this.mover=null;if(m.done)m.done();}
        },

        // Une larme gonfle au bord de l'œil (0), glisse sur la joue (1), tombe (2), éclate au sol (3)
        _cry:function(dt){
            var r=this.rig,u=r.u,L=this.tears,i,d;
            this.nextTear-=dt;
            if(this.nextTear<=0){
                this.nextTear=rnd(.55,1.5);this.eye=1-this.eye;
                if(this.mood>.6&&this.state!=='sleeping'&&L.length<6)L.push({e:this.eye,step:0,t:0,q:0,X:0,Y:0,v:0,s:rnd(.8,1.1)});
            }
            for(i=L.length-1;i>=0;i--){
                d=L[i];d.t+=dt;
                if(d.step===0){if(d.t>.5){d.step=1;d.t=0;}}
                else if(d.step===1){d.q=Math.pow(d.t/.95,1.7);if(d.q>=1){d.q=1;d.step=2;d.v=120*u;}}
                else if(d.step===2){
                    d.v+=2300*u*dt;d.Y+=d.v*dt;d.X-=this.speed*dt*.6;
                    if(d.Y>=r.gy+4*u){d.Y=r.gy+4*u;d.step=3;d.t=0;}
                }else if(d.t>.36||!d.free)L.splice(i,1); // jamais affichée : on l'oublie
            }
        },

        update:function(dt){
            var r=this.rig,p=this.pose,sp=this.sp,i,k;
            if(this.next&&this.next.ready){r=this.rig=this.next;this.next=null;}
            if(!r)return;
            this.t+=dt;var t=this.t;
            if(this.mover)this._stepMover(dt);

            // Vitesse mesurée sur la distance réellement parcourue : les pattes ne patinent pas
            var v=this.dist/Math.max(dt,.001);this.speed+=(v-this.speed)*(1-Math.exp(-dt*14));
            var nominal=r.stride*1.9;
            this.run=r.kind==='biped'?ss(2.2,3.4,this.speed/nominal):0; // au pas de course : la foulée s'allonge, un pied quitte le sol avant que l'autre se pose
            this.stepLen=r.stride*clamp(Math.sqrt(this.speed/nominal),.55,1.35+.75*this.run+(r.kind==='quad'?.32*ss(8,14,this.speed/nominal):0));
            // Au galop, la foulée s'allonge au lieu de s'accélérer sans fin
            this.phase=fract(this.phase+(r.kind==='quad'?Math.min(this.dist*.45/this.stepLen,dt*3.3*this.tempo):this.dist*(.6-.2*this.run)/this.stepLen));
            this.dist=0;
            this.walkW+=((this.speed>nominal*.05?1:0)-this.walkW)*(1-Math.exp(-dt*9));

            resetPose(p);
            // Respiration + léger balancement
            var br=Math.sin(t*(this.slow?1.5:2)*(.8+.2*this.tempo)+this.seed);
            p.bsy+=.011*br;p.bsx+=.006*br;p.hy-=2.4*br;p.wr-=.02*br;
            var calm=1-this.walkW;
            p.bx+=calm*3.5*wob(t*.55,this.seed);p.br+=calm*.013*wob(t*.55,this.seed+.5);p.tr+=.035*wob(t*1.3,this.seed);

            for(k in STATES){
                var m=this.mix[k]||0,to=this.state===k?1:0;
                if(!m&&!to)continue;
                m+=(to-m)*(1-Math.exp(-dt*5));if(!to&&m<.004)m=0;this.mix[k]=m;
                if(m)STATES[k](p,t,m);
            }

            // Chagrin : paupières lourdes, sanglots par petites salves. Un câlin le console à moitié.
            var grief=r.jaw?this.sad*(this.state==='cuddle'?.4:1):0;
            this.mood+=(grief-this.mood)*(1-Math.exp(-dt*2.4));if(!grief&&this.mood<.01)this.mood=0;
            this.quiv=0;
            if(this.mood){
                lidTo(p,-.45,this.mood);
                var sob=fract(t/5.4+this.seed),hic=sob<.24&&this.state!=='sleeping'&&this.state!=='eating'?Math.pow(Math.sin(sob/.24*Math.PI*3),2)*this.mood:0;
                p.by-=4*hic;p.bsy+=.016*hic;p.hr-=.035*hic;p.hy-=4*hic;p.wr+=.05*hic;this.quiv=hic*Math.sin(t*44)+.25*this.mood*Math.sin(t*9);
            }
            if(this.mood||this.tears.length)this._cry(dt);

            // Regard : change de cible par saccades
            this.nextSac-=dt;
            var asleep=this.state==='sleeping',low=this.state==='sad'||this.state==='sick';
            if(this.nextSac<=0){
                var amp=asleep?0:(low?.45:(this.walkW>.5?.45:1)),nerv=this.state==='scared';
                this.nextSac=nerv?rnd(.15,.5):(this.slow?rnd(1.2,3.6):(low?rnd(1.4,4):rnd(.35,2.4)));
                if(this.state==='reading'||this.state==='cuddle')amp*=.25;
                this.sac={hr:rnd(-.085,.085)*amp,fx:rnd(-9,9)*amp,fy:rnd(-4,5)*amp,hx:rnd(-6,6)*amp,hy:rnd(-5,4)*amp};
                if(Math.random()<.35)this.nextBlink=Math.min(this.nextBlink,.05); // on cligne souvent en tournant la tête
            }
            p.hr+=sp.hr.step(this.sac.hr,dt);p.fx+=sp.fx.step(this.sac.fx,dt);p.fy+=sp.fy.step(this.sac.fy,dt);p.hx+=sp.hx.step(this.sac.hx,dt);p.hy+=sp.hy.step(this.sac.hy,dt);

            // Volume : la tête pivote avec le regard, le corps accompagne avec un peu de retard
            var side=this.face<0?-1:1,gz=this.gazeT>0&&!asleep?Math.min(1,this.gazeT*3):0;if(gz)this.gazeT-=dt;
            var lx=sp.lx.step(gz*this.gazeX*side,dt),ly=sp.ly.step(gz*this.gazeY,dt);
            p.yh+=p.fx*.024+lx*.42;p.ph+=p.fy*.016+ly*.2;p.hr+=ly*.1+lx*.03;p.hx+=lx*7;p.hy+=ly*5;p.fx+=lx*4;p.fy+=ly*4;
            p.yh=clamp(p.yh,-.46,.3);p.yb+=lx*.12+.035*wob(t*.55,this.seed*9)*(asleep?0:1);
            if(this.walkW>.002){walkPose(p,this,r,this.walkW);p.yb+=.1*Math.sin(this.phase*TAU)*this.walkW;p.yh-=.06*Math.sin(this.phase*TAU)*this.walkW;}
            // Vent : la tête rentre un peu, la queue se couche
            var gust=(this.indoor?STUDIO:light).wind*side;if(gust){p.tr+=gust*(.12+.05*Math.sin(t*5.3+this.seed*7));p.br+=gust*.025;p.wr+=Math.abs(gust)*.05*(1+Math.sin(t*9));}

            // Petits gestes spontanés
            if(this.auto&&!this.gest&&this.state==='idle'&&this.walkW<.1){
                this.nextGest-=dt;
                if(this.nextGest<=0){this.nextGest=rnd(2.5,7);var L=this.auto;this.play(L[Math.floor(Math.random()*L.length)]);}
            }
            if(this.gest){
                this.gest.t+=dt;var u=this.gest.t/this.gest.d;
                if(u>=1)this.gest=null;else this.gest.g.f(p,u,this.gest.t,this);
            }
            // Casque de cosmonaute : il s'ouvre pour manger ou se laver
            var hood=this.helmet&&!/eating|shower|brushing/.test(this.state)?1:0;this.dome+=clamp(hood-this.dome,-dt*2.6,dt*2.6);
            // Pesanteur martienne : trois fois plus faible, tout rebondit
            if(this.floaty)p.jump=Math.min(125,p.jump*1.8+this.walkW*20*Math.abs(Math.sin(this.phase*TAU)));
            if(this.talkT>0){this.talkT-=dt;var te=ss(0,.25,this.talkT);p.hr+=.05*te*Math.sin(t*15);p.hy-=3*te*Math.abs(Math.sin(t*15));}

            // Demi-tour : pivote rapidement avec un petit pas
            if(this.face!==this.facing){
                var vol=solid(r),rate=dt*(vol?(r.kind==='quad'?7:r.kind==='biped'?3.7:4.6):9),was=this.face<0;this.face+=clamp(this.facing-this.face,-rate,rate);
                if((this.face<0)!==was)this.tears.forEach(function(d){if(d.free)d.X=r.w-d.X;}); // une larme déjà tombée reste où elle est
                var tn=1-this.face*this.face;
                if(vol){
                    // vu de face, ce qui penchait vers l'avant ne penche plus d'aucun côté
                    var flat=1-spin(this).h;['bx','br','hx','hr','fx','yb','yh','tr','gr'].forEach(function(q){p[q]*=flat;});p.feet.forEach(function(f){f.x*=flat;f.r*=flat;});
                    // deux petits pas sur place : une patte puis l'autre
                    var go=this.face*this.facing,up=Math.sin(Math.PI*clamp(go<0?go+1:go,0,1)),n=go<0?0:1;
                    p.feet[n].y-=17*up;p.feet[n].r+=.12*up;p.by-=5*tn;p.bsy+=.012*tn;p.br+=(n?-1:1)*.028*up;p.tr+=.1*tn;p.hy-=3*tn;p.wr+=.07*tn;
                }else{p.by-=7*tn;p.br+=.03*tn;p.yb-=.55*tn;p.yh-=.25*tn;}
            }

            // Élan du glissement : le corps suit le mouvement, la tête et la queue rattrapent
            var kx=sp.kx.step(0,dt)*side,ky=sp.ky.step(0,dt);
            p.bx+=kx*20;p.br+=kx*.15;p.hr+=kx*.07;p.tr-=kx*.22;p.wr+=Math.abs(kx)*.3+Math.max(0,-ky)*.45;
            p.by+=ky*15;p.bsy-=ky*.045;p.bsx+=ky*.03;p.hy+=ky*7;p.jump+=Math.max(0,-ky)*30;

            // Rebond au toucher
            var q=sp.squash.step(0,dt);p.bsy-=q*.9;p.bsx+=q*.7;p.by+=q*50;

            // Queue et pièce suivent avec un temps de retard
            var tl=p.br*1.6;p.tr+=clamp(sp.tail.step(tl,dt)-tl,-.4,.4);
            tl=p.by-p.jump;p.tr+=clamp((tl-sp.tailY.step(tl,dt))*.007,-.35,.35);
            var hx=p.bx+p.hx+(p.br+p.hr)*110;p.cr+=clamp((hx-sp.prop.step(hx,dt))*.011,-.3,.3);
            if(r.basket)p.cr*=.6;

            // Clignement
            this.nextBlink-=dt;
            if(this.nextBlink<=0){this.blink=0;this.nextBlink=Math.random()<.18?.22:rnd(1.4,5.5);}
            if(this.blink<1){this.blink=Math.min(1,this.blink+dt/(this.slow?.24:.19));var bl=this.blink<.4?ss(0,.4,this.blink):1-ss(.5,1,this.blink);lidTo(p,.82,bl);}
            this.wave+=dt*(2.2+this.speed/nominal*3);

            if(r.kind==='ghost'){p.jump+=16+12*Math.sin(t*1.5);p.br+=.022*Math.sin(t*1.1);p.hr+=.03*Math.sin(t*.9+1);}
        }
    };

    // ═══════════════════════════════════════════════════════
    //  RENDU WEBGL (un seul contexte, partagé)
    // ═══════════════════════════════════════════════════════
    var VS='attribute vec2 a_p;attribute vec4 a_i;attribute vec4 a_w;attribute vec4 a_x;attribute vec2 a_d;uniform vec2 u_w;'+
        'uniform vec3 u_b['+(NB*2)+'];uniform vec4 u_r;uniform vec2 u_f;uniform vec4 u_v;uniform vec3 u_y;uniform vec2 u_o;varying vec2 v_p;varying vec3 v_a;'+
        'vec2 sk(float i,vec3 p){int k=int(i+.5)*2;return vec2(dot(u_b[k],p),dot(u_b[k+1],p));}'+
        'vec2 all(vec3 p){return sk(a_i.x,p)*a_w.x+sk(a_i.y,p)*a_w.y+sk(a_i.z,p)*a_w.z+sk(a_i.w,p)*a_w.w;}'+
        // le dessin a une épaisseur (a_x.z) : en pivotant, ce qui est devant se déplace plus que le bord
        'void main(){v_p=a_p;float s=u_v.y-a_p.y*u_v.z+a_p.x*.012,h=a_x.w,g=u_y.x+u_y.y*h;'+
        'vec2 p=a_p+u_f*a_x.x+vec2(sin(s)+u_v.w,cos(s*.8)*.45)*u_v.x*a_x.y;'+
        'p.x+=a_x.z*g-(p.x-mix(u_o.x,u_o.y,h))*g*g*.5;p.y+=a_x.z*u_y.z*h;float T=mix(u_w.x,u_w.y,h);p+=a_d*T;g-=.6*T;'+
        'vec2 q=all(vec3(p,1.));v_a=vec3(normalize(all(vec3(1.,0.,0.))+vec2(1e-4,0.)),g);'+
        'gl_Position=vec4(q*u_r.xy+u_r.zw,0.,1.);}';
    // Le visage se joue ici, sur l'unique dessin du personnage. u_m = tristesse, de 0 à 1.
    //  jaw  : replie le bec en moue. Six courbes données en 4 points : haut, lèvre, mandibule, menton, puis lèvre et menton tristes
    //  brow : remonte le bout intérieur des sourcils      lid : paupière couleur peau bordée d'un trait, larmes au bord de l'œil
    var FS='#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n'+
        'varying vec2 v_p;varying vec3 v_a;uniform sampler2D u_t;uniform sampler2D u_q;uniform vec4 u_k;uniform vec4 u_L;uniform vec3 u_S;uniform vec3 u_A;uniform vec3 u_G;uniform vec3 u_R;uniform vec3 u_Z;'+
        'uniform vec2 u_s;uniform vec4 u_e0;uniform vec4 u_e1;uniform float u_l;uniform vec3 u_c;'+
        'uniform float u_m;uniform vec4 u_j[6];uniform vec2 u_x;uniform vec4 u_w0;uniform vec4 u_w1;uniform float u_n;'+
        'float ink=0.;vec2 jaw(vec2 p){float t=(p.x-u_x.x)/u_x.y,w=smoothstep(-.34,0.,t)*(1.-smoothstep(1.,1.16,t))*u_m;if(w<=0.)return p;'+
        'float s=clamp(t,0.,1.),a=s-1./3.,b=s-2./3.,c=s-1.;vec4 k=vec4(-4.5*a*b*c,13.5*s*b*c,-13.5*s*a*c,4.5*s*a*b);'+
        'float T=dot(k,u_j[0]),U=dot(k,u_j[1]),L=dot(k,u_j[2]),D=dot(k,u_j[3]),m=dot(k,u_j[4]),n=dot(k,u_j[5]),B=max(D,n)+u_x.y*.3,'+
        'M=mix(U,m,w),K=mix(L,m+u_x.y*.025,w),N=mix(D,n,w),y=p.y,e=u_x.y*.022;if(y<=T||y>=B)return p;'+
        'ink=u_m*smoothstep(e*1.5,e*.5,abs(y-(M+K)*.5))*smoothstep(.0,.1,t)*(1.-smoothstep(.93,1.,t));'+
        // la commissure, étirée, emprunte la couleur du bec un peu plus loin
        'float x=p.x+w*u_x.y*.17*pow(1.-s,4.)*smoothstep(T,T+3.,y)*(1.-smoothstep(N,B,y));'+
        'if(y<M)return vec2(x,T+(y-T)*(U-T)/(M-T));if(y<K)return vec2(x,U+(y-M)*(L-U)/(K-M));if(y<N)return vec2(x,L+(y-K)*(D-L)/(N-K));return vec2(x,D+(y-N)*(B-D)/(B-N));}'+
        'float brow(vec2 p,vec4 e,float s){vec2 q=(p-e.xy)/e.zw;return s*u_m*e.w*.5*clamp(q.x*1.5,-1.,1.)*(1.-smoothstep(.4,1.,length(vec2(q.x,q.y*(q.y>0.?1.7:1.)))));}'+
        'float gaze(vec2 p,vec4 e){vec2 q=(p-e.xy)/e.zw;return u_m*e.w*.2*max(0.,1.-dot(q,q));}'+
        'vec3 lid(vec3 c,float a,vec4 e,float s){vec2 d=(v_p-e.xy)/e.zw;float r=dot(d,d);if(r>1.35)return c;'+
        'float y=(u_l<0.?u_l:u_l*.5)*sqrt(max(0.,1.-min(1.,d.x*d.x)))-s*d.x*.42*u_m*(1.-smoothstep(-.1,.7,u_l)),m=1.-smoothstep(.88,1.1,r);'+
        // eau : un croissant au bas de l'œil, avec un reflet qui tremble
        'vec2 g=d+vec2(0.,.3+.03*sin(u_n*2.3+s));float o=dot(g,g),h=smoothstep(.97,1.03,o)*(1.-smoothstep(.98,1.1,r))*(1.-smoothstep(.36,.5,c.g-c.b))*u_m,'+
        'f=1.-smoothstep(.05,.13,length((d-vec2(-.34*s+.07*sin(u_n*1.7),.82))*vec2(.55,1.)));'+
        'c=mix(c,mix(c*.35+vec3(.3,.5,.68)*a,vec3(.92,.97,1.)*a,max(f,.75*(1.-smoothstep(1.03,1.13,o)))),h*.9);'+
        'c=mix(c,u_c*(.9+.14*d.y)*a,m*max(1.-smoothstep(y-.08,y+.04,d.y),smoothstep(.35,.7,u_l)));'+
        'return mix(c,vec3(.1,.055,.04)*a,m*(1.-smoothstep(.09,.24,abs(d.y-y)))*(1.-smoothstep(.55,.95,d.x*d.x)*step(0.,u_l)));}'+
        // Éclairage. u_L direction du soleil ou de la lune, u_S sa couleur, u_A lumière du ciel, u_G renvoyée par le sol, u_R contre-jour.
        // u_Z : mouillé, neige, éclair
        'vec3 light(vec3 c,float a,vec2 p){if(u_k.y==0.||a<=0.)return c;vec3 n=texture2D(u_q,p/u_s).xyz;n.xy=n.xy*2.-1.;n.x*=u_k.y;n.y+=.004;n.z=sqrt(max(.04,1.-dot(n.xy,n.xy)));'+
        'n=vec3(n.x+n.z*v_a.z,n.y,n.z-n.x*v_a.z);n.xy=vec2(n.x*v_a.x-n.y*v_a.y,n.x*v_a.y+n.y*v_a.x);n.x*=u_L.w;n=normalize(n);'+
        'float l=dot(c,vec3(.3,.59,.11))/a,d=max(0.,(dot(n,u_L.xyz)+.22)/1.22),up=-n.y;'+
        'float w=u_Z.x*(.55+.45*smoothstep(-.6,.5,up));c*=1.-.22*w;'+
        // la neige se pose sur les grandes surfaces tournées vers le ciel, pas sur les petits détails du visage
        'float sn=0.;if(u_Z.y>.01){vec2 g=texture2D(u_q,p/u_s,2.3).xy*2.-1.;g.x*=u_k.y;float q=-(g.x*v_a.y+g.y*v_a.x);sn=u_Z.y*smoothstep(.28,.55,q*.8+up*.2+.1*sin(p.x*.31+sin(p.y*.23)*2.)*sin(p.y*.27)-.16*(1.-u_Z.y));}'+
        'c=mix(c,vec3(.93,.96,1.)*a,sn);'+
        'float g=max(.1+.55*(1.-smoothstep(.04,.24,l)),w*.85)*(1.-sn);'+
        'vec3 e=mix(u_G,u_A,.5+.5*up)+u_S*d;'+
        'vec3 o=c*e;float k=max(0.,dot(n,normalize(u_L.xyz+vec3(0.,0.,1.))));o+=(u_S*pow(k,14.+46.*g)*g*(.45+.75*w))*a;'+
        'float f=pow(1.-n.z,2.2);o+=u_R*f*max(0.,.35+.65*dot(n.xy,normalize(vec2(u_L.x*1.4,-.8))))*(c*.75+.22*a);'+
        'o+=c*u_Z.z*(.6+.6*max(0.,up))+vec3(.5,.6,.8)*a*u_Z.z*f*.5;return min(o,vec3(a));}'+
        'void main(){vec2 p=v_p;bool F=u_m>.003&&abs(p.x-u_x.x-u_x.y*.5)<u_x.y*1.5&&abs(p.y-u_e0.y)<u_x.y*1.25;if(F){p=jaw(p);p.y+=brow(p,u_w0,1.)+brow(p,u_w1,-1.)-gaze(p,u_e0)-gaze(p,u_e1);}'+
        'vec4 c=texture2D(u_t,p/u_s,-.7);if(F||(u_m<=.003&&u_l>-.97)){c.rgb=lid(c.rgb,c.a,u_e0,1.);c.rgb=lid(c.rgb,c.a,u_e1,-1.);}'+
        'c.rgb=mix(c.rgb,vec3(.2,.07,.02)*c.a,ink*.85);c.rgb=mix(c.rgb,(c.rgb*.86+dot(c.rgb,vec3(.3,.55,.15))*vec3(.05,.06,.09)),u_m);'+
        'if(u_k.x>.5){gl_FragColor=vec4(0.,0.,0.,c.a*(1.-smoothstep(.25,1.,(u_k.z-v_p.y)*u_k.w)));return;}gl_FragColor=vec4(light(c.rgb,c.a,p),c.a);}';

    var cv=null,gl=null,U={},A={},dead=false,DPR=1;
    function initGL(){
        if(gl||dead)return !!gl;
        try{
            cv=document.createElement('canvas');cv.width=cv.height=512;
            var o={alpha:true,premultipliedAlpha:true,antialias:DPR<1.5,depth:false,stencil:false,preserveDrawingBuffer:false};
            gl=cv.getContext('webgl',o)||cv.getContext('experimental-webgl',o);
            if(!gl||!setupGL())throw 0;
            cv.addEventListener('webglcontextlost',function(e){e.preventDefault();dropGL();});
            cv.addEventListener('webglcontextrestored',function(){dead=!setupGL();});
        }catch(e){dead=true;gl=null;}
        return !!gl;
    }
    // Contexte perdu (fréquent au retour d'arrière-plan sur mobile) : on repasse sur l'image simple
    function dropGL(){dead=true;for(var k in rigs)rigs[k].tex=rigs[k].bump=rigs[k].mesh=null;}
    function setupGL(){
        function sh(t,s){var h=gl.createShader(t);gl.shaderSource(h,s);gl.compileShader(h);return h;}
        var p=gl.createProgram();gl.attachShader(p,sh(gl.VERTEX_SHADER,VS));gl.attachShader(p,sh(gl.FRAGMENT_SHADER,FS));gl.linkProgram(p);
        if(!gl.getProgramParameter(p,gl.LINK_STATUS))return false;
        gl.useProgram(p);
        ['u_y','u_o','u_q','u_k','u_L','u_S','u_A','u_G','u_R','u_Z','u_b','u_r','u_f','u_v','u_s','u_e0','u_e1','u_l','u_c','u_m','u_j','u_x','u_w0','u_w1','u_n','u_w'].forEach(function(n){U[n]=gl.getUniformLocation(p,n);});
        ['a_p','a_i','a_w','a_x','a_d'].forEach(function(n){A[n]=gl.getAttribLocation(p,n);gl.enableVertexAttribArray(A[n]);});
        gl.uniform1i(U.u_t=gl.getUniformLocation(p,'u_t'),0);gl.uniform1i(U.u_q,1);
        gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.clearColor(0,0,0,0);
        return true;
    }
    // Copie en puissance de 2 : nécessaire aux mipmaps, donc à un dessin net en petite taille
    function texture(r,img,w,h,pre){
        var c=document.createElement('canvas');c.width=w;c.height=h;
        var x=c.getContext('2d');x.imageSmoothingQuality='high';if(r.left){x.translate(w,0);x.scale(-1,1);}x.drawImage(img,0,0,w,h);
        var t=gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,t);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,pre);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,c);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.generateMipmap(gl.TEXTURE_2D);return t;
    }
    function upload(r){
        if(r.tex)return true;
        try{
            r.tex=null;var t=texture(r,r.img,512,r.w/r.h>.85?512:1024,true);
            r.bump=null;r.deep=null;
            if(r.rel){
                r.bump=texture(r,r.rel,256,r.w/r.h>.85?256:512,false);
                var dw=128,dh=Math.round(128*r.h/r.w),dc=document.createElement('canvas'),dx=dc.getContext('2d'),px,q;dc.width=dw;dc.height=dh;
                if(r.left){dx.translate(dw,0);dx.scale(-1,1);}dx.drawImage(r.rel,0,0,dw,dh);
                px=dx.getImageData(0,0,dw,dh).data;r.deep={w:dw,h:dh,v:new Uint8Array(dw*dh)};
                for(q=0;q<dw*dh;q++)r.deep.v[q]=px[q*4+2];
                if(r.legs.length&&r.face&&(r.tail||r.gun)){ // silhouette, pour la vue de face
                    dx.clearRect(0,0,dw,dh);dx.drawImage(r.img,0,0,dw,dh);px=dx.getImageData(0,0,dw,dh).data;r.solid={w:dw,h:dh,v:new Uint8Array(dw*dh)};
                    for(q=0;q<dw*dh;q++)r.solid.v[q]=px[q*4+3];
                    profile(r);
                }
            }
            var m=buildMesh(r),vb=gl.createBuffer(),ib=gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bufferData(gl.ARRAY_BUFFER,m.v,gl.STATIC_DRAW);
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,m.i,gl.STATIC_DRAW);
            r.mesh={vb:vb,ib:ib,n:m.i.length};r.tex=t;return true;
        }catch(e){dead=true;return false;} // ex. page ouverte en file:// : l'image ne peut pas être lue
    }
    var jaw=new Float32Array(24);
    // Lumière du moment. Le jeu remplace Puppet.light par celle du ciel ; STUDIO sert hors du décor (écrans, menus).
    var STUDIO={dir:[-.42,-.62,.66],sun:[.6,.58,.54],sky:[.62,.64,.68],ground:[.5,.47,.43],rim:[.5,.55,.65],wet:0,snow:0,flash:0,wind:0,shade:[0,.2,.3]},light=STUDIO;
    // flat : silhouette noire et floue, pour l'ombre portée
    // other : l'autre profil, fondu dans le premier au milieu d'un demi-tour
    function drawGL(a,flat,other){
        var r=a.rig,p=a.pose,m=r.mesh,V=a.cell,u=r.u,up=V===r.view?p.jump*u:0,l=a.indoor?STUDIO:light;
        gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,r.bump||r.tex);
        gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,r.tex);
        gl.bindBuffer(gl.ARRAY_BUFFER,m.vb);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,m.ib);
        gl.vertexAttribPointer(A.a_p,2,gl.FLOAT,false,64,0);gl.vertexAttribPointer(A.a_i,4,gl.FLOAT,false,64,8);
        gl.vertexAttribPointer(A.a_w,4,gl.FLOAT,false,64,24);gl.vertexAttribPointer(A.a_x,4,gl.FLOAT,false,64,40);gl.vertexAttribPointer(A.a_d,2,gl.FLOAT,false,64,56);
        solve(r,p);if(!flat&&!other){trackTears(a);trackDome(a);}gl.uniform3fv(U.u_b,B);
        var f=turnW(a)*(other?-1:1),dir=f<0?-1:1,T=turningOf(a),hw=(V[2]-V[0])/2,hh=(V[3]-V[1])/2,gust=l.wind||0;
        gl.uniform2f(U.u_w,T?T.b:0,T?T.h:0);
        gl.uniform4f(U.u_r,f/hw,-1/hh,(r.w/2-V[0]-hw-f*r.w/2)/hw,(V[1]+hh+up)/hh);
        gl.uniform2f(U.u_f,p.fx*u*.55,p.fy*u*.55);
        gl.uniform3f(U.u_y,p.yb,p.yh,p.ph);gl.uniform2f(U.u_o,r.px,r.neck?r.neck[0]:r.px);
        gl.uniform4f(U.u_v,r.kind==='ghost'?15:(2.6+3.4*Math.abs(gust))*u,a.wave,r.kind==='ghost'?.02:.03,gust*1.6*dir);
        gl.uniform2f(U.u_s,r.w,r.h);
        gl.uniform4f(U.u_k,flat?1:0,r.bump?(r.left?-1:1):0,r.gy,1/((r.box[3]-r.box[1])*1.02));
        if(!flat&&r.bump){
            gl.uniform4f(U.u_L,l.dir[0],l.dir[1],l.dir[2],dir);gl.uniform3fv(U.u_S,l.sun);gl.uniform3fv(U.u_A,l.sky);gl.uniform3fv(U.u_G,l.ground);gl.uniform3fv(U.u_R,l.rim);
            gl.uniform3f(U.u_Z,a.indoor?0:Math.max(l.wet,a.wet3d||0),l.snow*(a.frost===undefined?1:a.frost),l.flash);
        }
        var e=r.eyes,z=[-999,-999,1,1],e0=e[0]||z,e1=e[1]||z;
        gl.uniform4f(U.u_e0,e0[0],e0[1],e0[2],e0[3]);gl.uniform4f(U.u_e1,e1[0],e1[1],e1[2],e1[3]);
        gl.uniform1f(U.u_l,p.lid);gl.uniform3f(U.u_c,r.lid[0]/255,r.lid[1]/255,r.lid[2]/255);
        var J=r.jaw,W=r.brow,mood=J?a.mood||0:0;gl.uniform1f(U.u_m,mood);
        if(mood){
            for(var i=0;i<24;i++)jaw[i]=J[2+(i>>2)][i&3]+(i>15?a.quiv*(J[1]-J[0])*.012:0);
            gl.uniform4fv(U.u_j,jaw);gl.uniform2f(U.u_x,J[0],J[1]-J[0]);gl.uniform1f(U.u_n,a.t%600);
            e0=W?W[0]:z;e1=W&&W[1]||z;gl.uniform4f(U.u_w0,e0[0],e0[1],e0[2],e0[3]);gl.uniform4f(U.u_w1,e1[0],e1[1],e1[2],e1[3]);
        }
        gl.drawElements(gl.TRIANGLES,m.n,gl.UNSIGNED_SHORT,0);
    }

    // Où se trouve un point du dessin une fois le personnage en mouvement (mêmes os que le maillage)
    var turning=null;
    function place(r,p,x,y){
        var k=weights(r,x,y),q=0,X=0,Y=0,i,w;
        if(turning){var d=front(r,x,y),T=turning.b+(turning.h-turning.b)*k.w[1][1];x+=d[0]*T;}
        x+=p.fx*r.u*k.face;y+=p.fy*r.u*k.face;
        for(i=0;i<k.w.length;i++){w=k.w[i];if(w[1]>0){X+=w[1]*apX(w[0],x,y);Y+=w[1]*apY(w[0],x,y);q+=w[1];}}
        return [X/q,Y/q];
    }
    // Trajet d'une larme sur la joue, q de 0 (œil) à 1 (menton)
    function cheek(r,p,e,q){
        var E=r.eyes[e],x=E[0]+E[2]*(e?.3:-.3),y=E[1]+E[3]*.92,end=r.face[1]+r.face[2]*(e?.5:.95);
        return place(r,p,x+Math.sin(q*5+e*2)*1.6*r.u,y+(end-y)*q);
    }
    // À appeler juste après solve() : les os doivent être ceux de cet acteur
    function trackTears(a){
        var r=a.rig,p=a.pose,i,e,d,c;a.wet=null;turning=turningOf(a);if(!r.jaw||(!a.mood&&!a.tears.length))return;
        if(a.mood>.3){a.wet=[[],[]];for(e=0;e<2;e++)for(i=0;i<6;i++)a.wet[e].push(cheek(r,p,e,i/5));}
        for(i=0;i<a.tears.length;i++){d=a.tears[i];if(d.step<2||(d.step===2&&!d.free)){c=cheek(r,p,d.e,d.q);d.X=c[0];d.Y=c[1];d.free=d.step===2;}}
    }
    // Casque : une bulle de verre qui suit la tête [x, y, rayon dans le dessin], posée sur un collier
    var DOMES={poussin:[262,165,185],petit_coq:[250,215,128],coq_ado:[264,208,142],coq_adulte:[266,160,152],coq_vieux:[284,196,146],chantal:[222,196,132]};
    function trackDome(a){
        var r=a.rig,d=DOMES[r.name];a.globe=null;if(!d||!a.helmet&&a.dome<=0)return;
        var T=turningOf(a),w=T?T.h:0;turning=null;
        var x=r.left?r.w-d[0]:d[0],c=place(r,a.pose,x,d[1]),q=place(r,a.pose,x,d[1]+d[2]*.9);a.globe=[c[0]+(r.w/2-c[0])*w,c[1],d[2],Math.atan2(c[0]-q[0],q[1]-c[1])*(1-w)]; // de face, il est bien au milieu
    }
    function drawDome(it){
        var a=it.a,r=a.rig,g=a.globe;if(!g)return;
        var c=it.ctx,k=it.k,f=turnW(a),jump=a.pose.jump*r.u,R=g[2]*k,sx=Math.abs(f),v=a.dome,l=(a.indoor?STUDIO:light).land,b=l?clamp((l[0]+l[1]+l[2])/3,.45,1):1,h;
        c.save();c.translate(it.x+(g[0]-r.w/2)*k*f,it.y+(g[1]-r.gy-jump)*k);c.rotate(g[3]*(f<0?-1:1));c.scale(.8+.2*sx,1);
        function col(q,w){return 'rgba('+Math.round(q[0]*b)+','+Math.round(q[1]*b)+','+Math.round(q[2]*b)+','+(w===undefined?1:w)+')';}
        // collier
        c.lineCap='round';c.beginPath();c.ellipse(0,R*.84,R*.62,R*.19,0,.1,Math.PI-.1);c.strokeStyle=col([92,98,122]);c.lineWidth=R*.2;c.stroke();
        c.beginPath();c.ellipse(0,R*.82,R*.62,R*.19,0,.12,Math.PI-.12);c.strokeStyle=col([232,236,246]);c.lineWidth=R*.13;c.stroke();
        c.beginPath();c.ellipse(0,R*.845,R*.62,R*.19,0,.5,Math.PI-.5);c.strokeStyle=col([240,112,52]);c.lineWidth=R*.045;c.stroke();
        // antenne et son voyant
        c.save();c.scale(f<0?-1:1,1);var tn=turningOf(a);if(tn)c.globalAlpha*=1-tn.b;
        c.beginPath();c.moveTo(-R*.63,R*.8);c.lineTo(-R*.98,R*.26);c.strokeStyle=col([170,176,196]);c.lineWidth=R*.04;c.stroke();
        c.fillStyle=a.t%1.6<.8?'#ff5a4a':'#8c2b2b';c.beginPath();c.arc(-R*.98,R*.24,R*.065,0,TAU);c.fill();c.restore();
        if(v>.01){
            c.globalAlpha=v*v;h=R*(.9+.1*v);
            var q=c.createRadialGradient(-h*.12,-h*.16,h*.35,0,0,h);q.addColorStop(0,'rgba(200,232,255,.03)');q.addColorStop(.72,'rgba(190,226,255,.1)');q.addColorStop(.93,'rgba(206,236,255,.34)');q.addColorStop(1,'rgba(240,250,255,.62)');
            c.fillStyle=q;c.beginPath();c.arc(0,0,h,0,TAU);c.fill();
            c.lineWidth=Math.max(1,R*.022);c.strokeStyle='rgba(255,255,255,'+(.4+.45*b)+')';c.stroke();
            // reflets : la fenêtre du ciel en haut à gauche, le sol en bas à droite
            c.fillStyle='rgba(255,255,255,'+(.24+.36*b)+')';c.beginPath();c.arc(0,0,h*.86,Math.PI*1.08,Math.PI*1.4);c.arc(-h*.05,-h*.05,h*.7,Math.PI*1.37,Math.PI*1.11,true);c.fill();
            c.beginPath();c.arc(0,0,h*.86,Math.PI*1.45,Math.PI*1.52);c.arc(-h*.03,-h*.05,h*.74,Math.PI*1.51,Math.PI*1.46,true);c.fill();
            c.strokeStyle=l?'rgba(255,190,140,.38)':'rgba(190,220,255,.38)';c.lineWidth=R*.05;c.beginPath();c.arc(0,0,h*.88,.12,.85);c.stroke();
        }
        c.restore();
    }
    function drawTears(it){
        var a=it.a,r=a.rig,c=it.ctx,k=it.k,f=turnW(a),jump=a.pose.jump*r.u,i,e,d;
        if(!r.jaw||(!a.wet&&!a.tears.length))return;
        // assez grosses pour se voir même sur le petit poussin
        var R=Math.max(8*r.u,1.9/(a.k||k))*(r.w>600?1.2:1)*k;
        function X(v){return it.x+(v-r.w/2)*k*f;}
        function Y(v,up){return it.y+(v-r.gy-(up?jump:0))*k;}
        c.save();c.lineCap=c.lineJoin='round';
        if(a.wet)for(e=0;e<2;e++){ // joue mouillée
            c.beginPath();for(i=0;i<6;i++)c[i?'lineTo':'moveTo'](X(a.wet[e][i][0]),Y(a.wet[e][i][1],1));
            var q=a.wet[e],h=c.createLinearGradient(0,Y(q[0][1],1),0,Y(q[5][1],1));h.addColorStop(0,'rgba(214,240,255,.75)');h.addColorStop(.6,'rgba(200,232,255,.4)');h.addColorStop(1,'rgba(200,232,255,0)');
            c.globalAlpha=(a.mood-.3)*1.1;c.lineWidth=R*.55;c.strokeStyle=h;c.stroke();
        }
        for(i=0;i<a.tears.length;i++){
            d=a.tears[i];var x=X(d.X),y=Y(d.Y,d.step<2),s=R*d.s,z;
            if(d.step===3){ // éclaboussure
                z=d.t/.36;c.globalAlpha=1-z;c.strokeStyle='#d8efff';c.lineWidth=R*.3;
                c.beginPath();c.ellipse(x,y,R*(.6+2.2*z),R*(.2+.7*z),0,0,TAU);c.stroke();
                c.fillStyle='#bfe3ff';
                for(e=-1;e<2;e++){c.beginPath();c.arc(x+e*R*2.4*z,y-R*(4+Math.abs(e)*-1.4)*z*(1-z)*1.6,R*.32,0,TAU);c.fill();}
                continue;
            }
            z=d.step===0?ss(0,.5,d.t):1;s*=z;if(s<.3)continue;
            var tail=d.step===0?1.3:(d.step===1?1.9+.6*d.q:2.5); // s'étire en prenant de la vitesse
            c.globalAlpha=1;c.beginPath();c.moveTo(x,y-s*tail);
            c.bezierCurveTo(x+s*.25,y-s*tail*.55,x+s,y-s*.55,x+s,y+s*.05);
            c.arc(x,y+s*.05,s,0,Math.PI);
            c.bezierCurveTo(x-s,y-s*.55,x-s*.25,y-s*tail*.55,x,y-s*tail);
            var g=c.createLinearGradient(0,y-s*tail,0,y+s);g.addColorStop(0,'#e4f5ff');g.addColorStop(.55,'#9fd3fb');g.addColorStop(1,'#4f9fe6');
            c.fillStyle=g;c.fill();c.lineWidth=Math.max(.5,s*.16);c.strokeStyle='rgba(20,62,120,.6)';c.stroke();
            c.fillStyle='rgba(255,255,255,.95)';c.beginPath();c.ellipse(x-s*.34,y-s*.1,s*.2,s*.36,.3,0,TAU);c.fill();
        }
        c.restore();
    }

    // Relire un canvas WebGL coûte cher sur mobile : à plusieurs, on le recopie une fois puis on découpe la copie
    // et la surface suit au plus juste ce qu'il y a à dessiner (elle rétrécit quand la foule est partie).
    var buf=null,bx=null,roomy=0;
    function fit(W,H){
        W=Math.ceil(W/64)*64;H=Math.ceil(H/64)*64;
        if(cv.width<W||cv.height<H){cv.width=Math.max(cv.width,W);cv.height=Math.max(cv.height,H);roomy=0;}
        else if(cv.width*cv.height>W*H*1.5){if(++roomy>40){cv.width=W;cv.height=H;roomy=0;}}
        else roomy=0;
    }
    function snapshot(n){
        if(n<3)return cv;
        if(!buf){buf=document.createElement('canvas');bx=buf.getContext('2d');}
        if(buf.width!==cv.width||buf.height!==cv.height){buf.width=cv.width;buf.height=cv.height;}
        else bx.clearRect(0,0,buf.width,buf.height);
        bx.drawImage(cv,0,0);return buf;
    }

    // Sans WebGL : la même moue et les mêmes paupières, dessinées une fois sur une copie de l'image, colonne par colonne
    function sadFace(r){
        if(r.sadImg)return r.sadImg;
        var c=r.sadImg=document.createElement('canvas'),x=c.getContext('2d'),J=r.jaw,W=J[1]-J[0],i,j;c.width=r.w;c.height=r.h;x.drawImage(r.img,0,0,r.w,r.h);
        for(i=Math.ceil(J[0]-W*.34);i<J[1]+W*.16;i++){
            var t=(i-J[0])/W,w=ss(-.34,0,t)*(1-ss(1,1.16,t)),s=clamp(t,0,1),a=s-1/3,b=s-2/3,e=s-1,k=[-4.5*a*b*e,13.5*s*b*e,-13.5*s*a*e,4.5*s*a*b],v=[];
            for(j=2;j<8;j++)v.push(k[0]*J[j][0]+k[1]*J[j][1]+k[2]*J[j][2]+k[3]*J[j][3]);
            var end=Math.max(v[3],v[5])+W*.3,from=[v[0],v[1],v[2],v[3],end],to=[v[0],v[1]+(v[4]-v[1])*w,v[2]+(v[4]+W*.025-v[2])*w,v[3]+(v[5]-v[3])*w,end];
            if(w<=0)continue;
            for(j=0;j<4;j++)if(from[j+1]>from[j]&&to[j+1]>to[j])x.drawImage(r.img,i,from[j],1,from[j+1]-from[j],i,to[j],1,to[j+1]-to[j]+.6);
            if(t>.06&&t<.96){x.fillStyle='rgba(51,18,5,.8)';x.fillRect(i,to[1]-W*.008,1,W*.035);}
        }
        for(i=0;i<r.eyes.length;i++){
            var E=r.eyes[i],q=i?-1:1;x.save();x.beginPath();x.ellipse(E[0],E[1],E[2],E[3],0,0,TAU);x.clip();
            x.beginPath();x.ellipse(E[0],E[1],E[2]*1.1,E[3]*1.1,0,0,TAU);x.ellipse(E[0],E[1]-E[3]*.3,E[2],E[3],0,0,TAU);x.fillStyle='rgba(150,205,245,.85)';x.fill('evenodd');
            x.beginPath();x.moveTo(E[0]-E[2]*1.2,E[1]+E[3]*(-.4+.45*q));x.quadraticCurveTo(E[0],E[1]-E[3]*.62,E[0]+E[2]*1.2,E[1]-E[3]*(.4+.45*q));x.lineTo(E[0]+E[2]*1.2,E[1]-E[3]*1.2);x.lineTo(E[0]-E[2]*1.2,E[1]-E[3]*1.2);x.closePath();
            x.fillStyle='rgb('+r.lid+')';x.fill();x.lineWidth=E[3]*.22;x.strokeStyle='#1a0e0a';x.stroke();x.restore();
        }
        return c;
    }

    var blob=null;
    function shadow(ctx,a,x,y,k,from,it){
        var r=a.rig;if(!r.legs.length)return;
        var s=1-clamp(a.pose.jump/170,0,.6),w=(r.box[2]-r.box[0])*.33*k*s,f=turnW(a)*(solid(r)?Math.sin(a.face*a.face*Math.PI/2):1);
        var mid=0;for(var i=0;i<r.legs.length;i++)mid+=(r.legs[i].a[0]+14)/r.legs.length;
        if(!blob){ // tache floue dessinée une seule fois
            blob=document.createElement('canvas');blob.width=128;blob.height=32;
            var c=blob.getContext('2d');c.scale(1,.25);
            var g=c.createRadialGradient(64,64,0,64,64,64);g.addColorStop(0,'rgba(8,20,6,.5)');g.addColorStop(.55,'rgba(8,20,6,.34)');g.addColorStop(1,'rgba(8,20,6,0)');
            c.fillStyle=g;c.fillRect(0,0,128,128);
        }
        // Silhouette couchée au sol à l'opposé du soleil : longue le soir, courte à midi, absente sous les nuages
        var l=a.indoor?STUDIO:light;
        if(from&&it.sw&&l.shade[2]>.02){
            var V=a.cell,h=V===r.view?0:a.pose.jump*r.u*k;
            ctx.save();ctx.globalAlpha=l.shade[2]*(1-clamp(a.pose.jump/260,0,.7));
            ctx.transform(1,0,-l.shade[0],-l.shade[1],x+h*l.shade[0],y-3*r.u*k+h*l.shade[1]);
            ctx.drawImage(from,it.sx,it.sy,it.sw,it.sh,(V[0]-r.w/2)*k,(V[1]-r.gy)*k,(V[2]-V[0])*k,(V[3]-V[1])*k);
            ctx.restore();
        }
        ctx.save();ctx.globalAlpha=s*(from?.62:1);
        ctx.drawImage(blob,x+(mid-r.w/2)*k*f-w*1.35,y-16*r.u*k-w*.33,w*2.7,w*.66);
        ctx.restore();
    }
    // Dessine une liste d'acteurs : {a, ctx, x, y, k} — x,y = milieu de l'image au sol, k = échelle
    // Zone que le GPU doit calculer : au plus près du dessin dans sa pose du moment, sinon une foule coûte cher.
    // Le saut est ajouté à la recopie. Faucheuse, chasseur et Chantal (voiles, fusil, panier) gardent toute la vue.
    function cell(a){
        var r=a.rig,p=a.pose,V=r.view,b=r.box,u=r.u;
        if(r.kind!=='bird'&&r.kind!=='quad')return V;
        var h=(b[3]-b[1])*.95,lean=clamp(Math.max(0,p.br)+Math.max(0,p.hr),0,1.3),back=clamp(Math.max(0,-p.br)+Math.max(0,-p.hr),0,1.3),slim=Math.abs(p.bx)+Math.abs(p.hx);
        var x0=b[0]-(r.kind==='quad'?125:45)*u-h*.6*Math.sin(back)-Math.abs(p.bx)*u,x1=b[2]+(55+slim)*u+h*Math.sin(Math.min(1.57,lean)),y0=b[1]-(r.kind==='quad'?65:75)*u,y1=b[3]+22*u;
        x0=Math.max(V[0],x0);x1=Math.min(V[2],x1);
        if(turningOf(a))return [Math.min(x0,r.w-x1),y0,Math.max(x1,r.w-x0),y1]; // en plein demi-tour : la place des deux profils
        return a.face<0?[r.w-x1,y0,r.w-x0,y1]:[x0,y0,x1,y1];
    }
    // Appareil lent : à plusieurs, on dessine moins fin plutôt que de saccader
    var fine=1,pace=.016,alone=0;
    function adapt(dt){
        pace+=(dt-pace)*.04;
        if(++alone>60){fine=1;return;} // plus de foule depuis une seconde
        if(pace>.024&&fine>.55){fine*=.85;pace=.018;}
    }
    // Range les dessins par étagères, du plus haut au plus bas, dans une surface à peu près carrée
    function pack(batch,area){
        var W=0,H=0,x=0,y=0,row=0,i,it,o=[];
        for(i=0;i<batch.length;i++){it=batch[i];o.push(it);W=Math.max(W,it.gw);if(it.sw)o.push(it.cast={gw:it.sw,gh:it.sh});if(it.mix>0)o.push(it.twin={gw:it.gw,gh:it.gh});}
        o.sort(function(a,b){return b.gh-a.gh;});
        W=Math.max(W,Math.ceil(Math.sqrt(area)*1.1/64)*64);
        for(i=0;i<o.length;i++){
            it=o[i];if(x+it.gw>W){x=0;y+=row;row=0;}
            it.gx=x;it.gy=y;x+=it.gw+2;row=Math.max(row,it.gh);H=Math.max(H,y+it.gh);
        }
        for(i=0;i<batch.length;i++){it=batch[i];if(it.sw){it.sx=it.cast.gx;it.sy=it.cast.gy;}}
        fit(W,H);
    }
    function paint(list){
        var use=initGL()&&!dead,i,it,r,V,batch=[],area=0;
        if(list.length>3)alone=0;
        function flush(){
            if(!batch.length)return;
            pack(batch,area);
            gl.viewport(0,0,cv.width,cv.height);gl.clear(gl.COLOR_BUFFER_BIT);
            for(i=0;i<batch.length;i++){it=batch[i];gl.viewport(it.gx,cv.height-it.gy-it.gh,it.gw,it.gh);drawGL(it.a);if(it.mix>0){gl.viewport(it.twin.gx,cv.height-it.twin.gy-it.gh,it.gw,it.gh);drawGL(it.a,false,true);}if(it.sw){gl.viewport(it.sx,cv.height-it.sy-it.sh,it.sw,it.sh);drawGL(it.a,true);}}
            var from=snapshot(batch.length+1);
            for(i=0;i<batch.length;i++){ // dans l'ordre reçu : les plus proches par-dessus
                it=batch[i];r=it.a.rig;V=it.a.cell;
                shadow(it.ctx,it.a,it.x,it.y,it.k,from,it);
                var X=it.x+(V[0]-r.w/2)*it.k,Y=it.y+(V[1]-r.gy-(V===r.view?0:it.a.pose.jump*r.u))*it.k;
                it.ctx.drawImage(from,it.gx,it.gy,it.gw,it.gh,X,Y,(V[2]-V[0])*it.k,(V[3]-V[1])*it.k);
                if(it.mix>0){it.ctx.save();it.ctx.globalAlpha*=it.mix;it.ctx.drawImage(from,it.twin.gx,it.twin.gy,it.gw,it.gh,X,Y,(V[2]-V[0])*it.k,(V[3]-V[1])*it.k);it.ctx.restore();}
                drawTears(it);drawDome(it);
            }
            batch=[];area=0;
        }
        for(var n=0;n<list.length;n++){
            it=list[n];r=it.a.rig;if(!r||!r.ready)continue;
            if(use&&upload(r)){
                var tn=turningOf(it.a);it.mix=tn?tn.mix:0;V=it.a.cell=cell(it.a);var s=(it.res||it.k)*(list.length>3?fine:1);it.gw=Math.ceil((V[2]-V[0])*s);it.gh=Math.ceil((V[3]-V[1])*s);
                var c3=r.legs.length&&(it.a.indoor?STUDIO:light).shade[2]>.02?Math.min(1,90/it.gh):0;it.sw=c3?Math.ceil(it.gw*c3):0;it.sh=Math.ceil(it.gh*c3);
                if(area&&area+it.gw*it.gh>2e6)flush();
                area+=it.gw*it.gh*(it.mix>0?2:1);batch.push(it);
            }else{ // sans WebGL : l'image entière, mais avec le même balancement
                var p=it.a.pose,c=it.ctx;shadow(c,it.a,it.x,it.y,it.k);
                c.save();c.translate(it.x+(r.px-r.w/2)*it.k*it.a.face,it.y+(r.py-r.gy+p.by-p.jump)*it.k);c.scale(turnW(it.a)*it.k*p.bsx,it.k*p.bsy);c.rotate(p.br+p.hr*.25);if(r.left)c.scale(-1,1);c.drawImage(r.img,r.left?r.px-r.w:-r.px,-r.py);
                if(it.a.mood&&r.jaw){c.globalAlpha=it.a.mood;c.drawImage(sadFace(r),-r.px,-r.py);}
                c.restore();solve(r,p);trackTears(it.a);trackDome(it.a);drawTears(it);drawDome(it);
            }
        }
        flush();
    }

    // ═══════════════════════════════════════════════════════
    //  LIAISON AVEC LA PAGE
    // ═══════════════════════════════════════════════════════
    var live=[],guests=[],focus=null,running=false,last=0,frame=0;
    function measure(a){
        var im=a.img,r=a.rig,W=im.offsetWidth,H=im.offsetHeight;
        a.dirty=false;a.shown=W>0&&H>0;a.indoor=!(im.closest&&im.closest('.plein-air'));if(!a.shown||!r)return;
        var k=a.k=Math.min(W/r.w,H/r.h),V=r.frame,d=DPR,c=a.canvas; // même cadrage que object-fit:contain
        a.res=k*d;a.lay=r;a.boxH=H;
        var cw=Math.ceil((V[2]-V[0])*k),ch=Math.ceil((V[3]-V[1])*k);
        if(c.width!==Math.ceil(cw*d)||c.height!==Math.ceil(ch*d)){c.width=Math.ceil(cw*d);c.height=Math.ceil(ch*d);}
        c.style.width=cw+'px';c.style.height=ch+'px';
        c.style.left=(im.offsetLeft+W/2+(V[0]-r.w/2)*k)+'px';c.style.top=(im.offsetTop+(H-r.h*k)/2+V[1]*k)+'px';
    }
    var ro=(typeof ResizeObserver!=='undefined')?new ResizeObserver(function(es){for(var i=0;i<es.length;i++)if(es[i].target._puppet)es[i].target._puppet.dirty=true;}):null;

    function tick(now){
        if(!live.length&&!guests.length){running=false;return;}
        requestAnimationFrame(tick);
        var dt=Math.min(.05,Math.max(.001,(now-last)/1000));last=now;frame++;
        var list=[],i,a;
        if(focus&&focus.classList.contains('hidden'))focus=null;
        for(i=live.length-1;i>=0;i--){
            a=live[i];
            if(a.temp&&!document.documentElement.contains(a.img)){live.splice(i,1);if(ro)ro.unobserve(a.img);continue;}
            if(a.next&&a.next.ready)a.dirty=true;
            // La mise en page peut bouger sans que l'image change de taille : on revérifie deux fois par seconde
            if(a.dirty||a.lay!==a.rig||(frame+i)%30===0)measure(a);
            if(!a.shown||a.hidden||(focus&&!focus.contains(a.img)))continue;
            a.update(dt);
            if(!a.rig){show(a,false);continue;}
            if(a.rig!==a.lay)measure(a);
            if(a.rig.ready)list.push(a);
        }
        var todo=[];
        for(i=0;i<list.length;i++){
            a=list[i];var c=a.canvas,r=a.rig,V=r.frame;
            a.cx.clearRect(0,0,c.width,c.height);
            todo.push({a:a,ctx:a.cx,k:a.res,x:(r.w/2-V[0])*a.res,y:(r.gy-V[1])*a.res});
        }
        // Les invités (la meute de renards) passent dans le même rendu : une seule relecture par image
        for(i=guests.length-1;i>=0;i--){var more=guests[i](dt);if(more)todo=todo.concat(more);else guests.splice(i,1);}
        adapt(dt);
        if(todo.length)paint(todo);
        for(i=0;i<list.length;i++)show(list[i],true);
    }
    // Bascule entre le dessin animé (canvas) et l'image d'origine
    function show(a,anim){
        if(a.gl===anim)return;a.gl=anim;
        a.img.style.visibility=anim?'hidden':'';a.canvas.style.display=anim?'':'none';
    }
    function start(){
        if(running)return;running=true;last=performance.now();
        DPR=Math.min(2,window.devicePixelRatio||1);requestAnimationFrame(tick);
    }

    return {
        Actor:Actor,
        paint:paint,
        // Lumière du décor (voir STUDIO), fournie à chaque image par le ciel
        setLight:function(l){light=l||STUDIO;},
        // N'animer que ce qui est dans el (un écran qui recouvre la scène), jusqu'à ce qu'il soit masqué
        focus:function(el){focus=el;},
        // Vrai pendant un mini-jeu : tout le reste se repose pour lui laisser la machine
        focused:function(){return !!focus&&!focus.classList.contains('hidden');},
        // fn(dt) est appelée à chaque image et renvoie la liste à dessiner, ou null pour s'arrêter
        join:function(fn){guests.push(fn);start();},
        // Anime une <img> existante. Le conteneur doit être positionné (relative / absolute).
        // temp : l'acteur s'arrête tout seul quand l'image quitte la page.
        attach:function(img,temp){
            if(!img)return null;
            var a=new Actor(rigName(img.getAttribute('src')));
            a.img=img;img._puppet=a;a.dirty=true;a.gl=null;a.temp=!!temp;
            img.style.transition='none';
            var c=a.canvas=document.createElement('canvas');c.className='puppet-canvas';c.style.display='none';
            a.cx=c.getContext('2d');img.parentNode.insertBefore(c,img.nextSibling);
            if(ro)ro.observe(img);
            live.push(a);start();
            return a;
        },
        create:function(src,imgCss){
            var d=document.createElement('div'),im=document.createElement('img');
            im.src=src;im.draggable=false;im.style.cssText='display:block;'+(imgCss||'width:100%');
            d.appendChild(im);d.actor=this.attach(im,true);
            return d;
        },
        preload:function(src){getRig(rigName(src));}
    };
})();
