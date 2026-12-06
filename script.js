/* =========================
   SETTINGS
========================= */

// Change to your deployed HTTPS API URL when you go live
const API_URL = "http://localhost:3000";

/* Services and plans. Must match servicePlans in backend/server.js exactly */
const servicePlans = {
    "Website Development": ["Basic Website", "Business Website", "Custom Development"],
    "Web Applications": ["Business Website", "Custom Development"],
    "Android Applications": ["Custom Development"],
    "E-Commerce Solutions": ["Business Website", "Custom Development"]
};

/* =========================
   CONTACT FORM
========================= */

const contactForm = document.getElementById("contactForm");

if (contactForm) {
    const statusEl = document.getElementById("formStatus");
    const submitBtn = document.getElementById("submitBtn");
    const serviceSelect = document.getElementById("service");
    const planSelect = document.getElementById("plan");

    function setStatus(text, type) {
        statusEl.textContent = text;
        statusEl.className = type ? "form-status " + type : "form-status";
    }

    function resetPlanSelect() {
        planSelect.innerHTML = '<option value="">Select a service first</option>';
        planSelect.disabled = true;
    }

    function fillServices() {
        Object.keys(servicePlans).forEach(function (service) {
            serviceSelect.appendChild(new Option(service, service));
        });
    }

    function fillPlans(service) {
        const plans = servicePlans[service];
        if (!plans) {
            resetPlanSelect();
            return;
        }
        planSelect.innerHTML = '<option value="">Select a plan</option>';
        plans.forEach(function (plan) {
            planSelect.appendChild(new Option(plan, plan));
        });
        planSelect.disabled = false;
    }

    fillServices();
    serviceSelect.addEventListener("change", function () {
        fillPlans(this.value);
    });

    // form.reset() doesn't restore the disabled state, so do it manually
    contactForm.addEventListener("reset", function () {
        setTimeout(resetPlanSelect, 0);
    });

    // Prefill when arriving from pricing: contact.html?service=...&plan=...
    const params = new URLSearchParams(window.location.search);
    const qService = params.get("service");
    const qPlan = params.get("plan");
    if (qService && servicePlans[qService]) {
        serviceSelect.value = qService;
        fillPlans(qService);
        if (qPlan && servicePlans[qService].includes(qPlan)) planSelect.value = qPlan;
    }

    contactForm.addEventListener("submit", async function (event) {
        event.preventDefault();
        setStatus("", "");

        const payload = {
            name: document.getElementById("name").value.trim(),
            email: document.getElementById("email").value.trim(),
            phone: document.getElementById("phone").value.trim(),
            service: serviceSelect.value,
            plan: planSelect.value,
            message: document.getElementById("message").value.trim(),
            website: document.getElementById("website").value // honeypot
        };

        if (!payload.name || !payload.email || !payload.service || !payload.plan || !payload.message) {
            setStatus("Please fill in all required fields.", "error");
            return;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) {
            setStatus("Please enter a valid email address.", "error");
            return;
        }

        submitBtn.disabled = true;
        const label = submitBtn.textContent;
        submitBtn.textContent = "Sending...";

        try {
            const res = await fetch(API_URL + "/api/contact", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            });

            let data = {};
            try { data = await res.json(); } catch (e) {}

            if (res.ok && data.success) {
                setStatus("Thank you! We'll get back to you soon.", "success");
                contactForm.reset();
            } else if (res.status === 429) {
                setStatus("Too many attempts. Please try again in a few minutes.", "error");
            } else if (data.errors) {
                setStatus(Object.values(data.errors).join(" "), "error");
            } else {
                setStatus(data.error || "Could not send your message. Please try again.", "error");
            }
        } catch (err) {
            setStatus("Network error. Is the backend running?", "error");
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = label;
        }
    });
}

/* =========================
   ACTIVE NAVIGATION
========================= */

const currentPage = window.location.pathname.split("/").pop() || "index.html";

document.querySelectorAll("nav a").forEach(function (link) {
    const page = (link.getAttribute("href") || "").split("#")[0];
    link.classList.toggle("active", page === currentPage);
});

/* =========================
   FOOTER YEAR
========================= */

const yearEl = document.getElementById("year");
if (yearEl) yearEl.textContent = new Date().getFullYear();