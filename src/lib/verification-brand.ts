// Shared Kivora verification artwork, based on the supplied orange-circle badge.
// Fixed artwork colors: never inherit status colors or theme foreground.
export const VERIFICATION_ORANGE = "#F85902";
export const VERIFICATION_CHECK_PATH = "M 26.8 49.5 L 45.3 65.1 L 73 37";
export const VERIFICATION_BADGE_MARKUP = '<circle cx="50" cy="50" r="50" fill="'+VERIFICATION_ORANGE+'"/><path d="'+VERIFICATION_CHECK_PATH+'" fill="none" stroke="#FFFFFF" stroke-width="8.8" stroke-linecap="round" stroke-linejoin="round"/>';

// Draw the same mark on downloadable PNG business cards and flyers.
export function drawVerificationBadge(ctx:CanvasRenderingContext2D,x:number,y:number,size:number){
 ctx.save();ctx.translate(x,y);ctx.scale(size/100,size/100);
 ctx.fillStyle=VERIFICATION_ORANGE;ctx.beginPath();ctx.arc(50,50,50,0,Math.PI*2);ctx.fill();
 ctx.strokeStyle="#FFFFFF";ctx.lineWidth=8.8;ctx.lineCap="round";ctx.lineJoin="round";
 ctx.beginPath();ctx.moveTo(26.8,49.5);ctx.lineTo(45.3,65.1);ctx.lineTo(73,37);ctx.stroke();
 ctx.restore();
}
