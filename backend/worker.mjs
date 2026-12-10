
import {
    createDocument,
    getDocument,
    updateDocument,
    deleteDocument
} from "./config/firebase-worker.mjs";

function jsonResponse(data, status = 200) {
    return Response.json(data, {
        status,
        headers: {
            "Cache-Control": "no-store"
        }
    });
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);

        try {
            // Health check
            if (
                url.pathname === "/api/health" &&
                request.method === "GET"
            ) {
                return jsonResponse({
                    success: true,
                    message: "ADT Cloudflare Worker is running"
                });
            }

            // Example: Create contact
            if (
                url.pathname === "/api/contact" &&
                request.method === "POST"
            ) {
                const data = await request.json();

                if (
                    !data.name ||
                    !data.email ||
                    !data.message
                ) {
                    return jsonResponse({
                        success: false,
                        message: "Required fields are missing"
                    }, 400);
                }

                // Temporary integration test.
                // Replace with your actual contact validation
                // and honeypot handling before production.
                const result = await createDocument(
                    env,
                    "contacts",
                    {
                        name: data.name,
                        email: data.email,
                        phone: data.phone || "",
                        service: data.service,
                        plan: data.plan,
                        message: data.message,
                        status: "new",
                        createdAt: new Date()
                    }
                );

                return jsonResponse({
                    success: true,
                    message: "Contact submitted successfully",
                    id: result.id
                }, 201);
            }

            // Static website assets
            return env.ASSETS.fetch(request);

        } catch (error) {
            console.error("ADT Worker error:", error);

            return jsonResponse({
                success: false,
                message: "Internal server error"
            }, 500);
        }
    }
};
