// ═══════════════════════════════════════════════════════════
// PUPPET_RIGS — articulations de chaque personnage, en pixels de son image.
// Lu par js/puppet.js. Si une image de assets/ est redessinée, son gréement est à refaire.
//  left  : 1 si le personnage est dessiné tourné vers la gauche
//  box   : zone utile [x0,y0,x1,y1]      hem  : bord bas du corps (les pattes passent dessous)
//  legs  : h=haut visible de la patte, a=cheville, r=contour [y,xGauche,xDroite] ; la plus proche en premier
//  neck  : pivot x,y puis hauteurs où la tête commence / finit de suivre le corps
//  split : limite entre queue et tête [x en haut, y de bascule, x en bas]
//  tail  : racine x,y, direction, longueur   wing : centre, rayons, épaule   beak : pointe du bec
//  jaw   : bec triste. x début, x fin, puis 6 courbes en 4 points : haut, lèvre du haut, lèvre du bas, menton, lèvre triste, menton triste
//  brow  : sourcils (centre, rayons), l'intérieur remonte avec le chagrin
//  face  : centre et rayon du visage          eyes : ellipses des yeux        lid  : couleur de paupière
// ═══════════════════════════════════════════════════════════
var PUPPET_RIGS={
  coq_adulte:{src:'assets/sprites/coq_adulte.webp',w:427,h:640,kind:'bird',box:[13,20,376,554],hem:[[0,277],[11,277],[16,343],[24,358],[30,357],[32,350],[35,376],[41,389],[48,396],[55,395],[56,388],[64,396],[72,393],[76,406],[81,406],[92,417],[97,416],[103,423],[111,424],[120,433],[135,463],[150,475],[151,471],[178,471],[179,477],[198,470],[209,456],[216,455],[237,481],[238,471],[267,471],[268,475],[298,455],[307,435],[320,422],[333,416],[336,407],[345,406],[350,398],[358,395],[361,384],[368,378],[372,147],[377,136],[426,136]],legs:[{h:471,a:[163,505],r:[[445,151,178],[459,151,178],[471,151,178],[482,147,181],[492,145,181],[503,144,182],[514,111,210],[524,111,216],[535,111,222],[545,143,222],[556,151,218]]},{h:471,a:[258,500],r:[[445,238,267],[459,238,267],[471,238,267],[481,235,271],[490,237,273],[500,233,285],[510,217,329],[520,216,336],[530,218,336],[539,252,336],[549,290,303]]}],neck:[255,310,355,200],split:[145,180,180],tail:[160,310,-0.93,-0.36,120],wing:[140,350,70,70,185,310],beak:[310,205],jaw:[241,304,[186.5,182,180,188],[187.5,193.5,193.5,199],[188.5,196,206.5,200],[191,207,215,203],[200,191,188,197],[205,204,203,201]],brow:[[245,117,30,13]],face:[290,165,90],eyes:[[246,157,20,18],[325,156,15,17]],lid:[163,62,5]}
};
// Francis doré : même dessin, même relief, même squelette — seule la couleur change
(function(){
    var a=PUPPET_RIGS.coq_adulte,b={},k;for(k in a)b[k]=a[k];
    b.legs=a.legs.map(function(g){return {h:g.h,a:g.a,r:g.r};});
    b.src='assets/sprites/coq_dore.webp';b.relief='coq_adulte';b.lid=[214,150,28];
    PUPPET_RIGS.coq_dore=b;
})();
