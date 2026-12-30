import { handlePrivacyRequest } from "@/lib/privacy/privacy-http";
import { privacyEndpointDependencies } from "@/lib/privacy/runtime";
import { privacyErrorResponse } from "@/lib/privacy/privacy-http";
export const runtime = "nodejs";

export async function GET(request: Request) { try { return handlePrivacyRequest(request, privacyEndpointDependencies()); } catch (error) { return privacyErrorResponse(error); } }
export async function POST(request: Request) { try { return handlePrivacyRequest(request, privacyEndpointDependencies()); } catch (error) { return privacyErrorResponse(error); } }
