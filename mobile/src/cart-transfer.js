const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function checkoutUrl(cart){
 const lines=Object.entries(cart);
 if(!lines.length||lines.length>40||lines.some(([id,qty])=>!uuid.test(id)||!Number.isSafeInteger(qty)||qty<1||qty>99))return null;
 return "https://kivoragh.shop/cart#kivora-cart="+encodeURIComponent(JSON.stringify(lines));
}
