import { NextResponse, type NextRequest } from "next/server";
export function proxy(request:NextRequest){
  const response=NextResponse.next();
  const path=request.nextUrl.pathname;
  if(!path.startsWith("/_next/static/")&&!path.startsWith("/_next/image/")&&!path.startsWith("/favicon")){
    response.headers.set("Cache-Control","private, no-store, max-age=0");
    response.headers.set("Pragma","no-cache");
  }
  response.headers.set("X-Content-Type-Options","nosniff");
  response.headers.set("Referrer-Policy","no-referrer");
  if(path.startsWith("/approvals")){
    response.headers.set("Content-Security-Policy","frame-ancestors 'none'; base-uri 'self'; object-src 'none'");
    response.headers.set("X-Frame-Options","DENY");
  }
  return response;
}
export const config={matcher:["/:path*"]};
