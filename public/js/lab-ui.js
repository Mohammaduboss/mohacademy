// Function to handle switching between Analytical Tabs
function switchTab(tabId) {
    // Hide all contents and remove active class from buttons
    document.querySelectorAll('.tab-content').forEach(tab => tab.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    
    // Show targeted content and activate clicked button
    document.getElementById(tabId).classList.add('active');
    event.currentTarget.classList.add('active');
}

// Shared renderer for expected grading access errors. The server remains
// authoritative for PRO entitlement; this helper only presents its response.
window.renderLabGradingError = function(content, message, requiresUpgrade = false) {
    if (!content) return;

    content.innerHTML = '';

    const wrapper = document.createElement('div');
    wrapper.style.cssText = 'text-align:center;color:#ef4444;padding:20px;';

    const heading = document.createElement('p');
    heading.style.fontWeight = '600';
    heading.textContent = message || 'We could not complete the AI evaluation. Please try again.';

    wrapper.appendChild(heading);

    if (requiresUpgrade) {
        const upgradeLink = document.createElement('a');
        upgradeLink.href = 'pricing.html';
        upgradeLink.textContent = 'Explore MohAcademy PRO';
        upgradeLink.style.cssText = 'display:inline-block;margin-top:12px;padding:10px 16px;border-radius:8px;background:#2563eb;color:#fff;text-decoration:none;font-weight:600;';
        wrapper.appendChild(upgradeLink);
    }

    content.appendChild(wrapper);
};

// --- SECURE GATEKEEPER ---
// Runs automatically when any lab page loads to prevent direct URL access
document.addEventListener('DOMContentLoaded', async () => {
    // 1. Get the current user
    const storedUser = localStorage.getItem('student') || localStorage.getItem('mohacademy_user') || localStorage.getItem('user');
    const currentUser = JSON.parse(storedUser || '{"isPremium": false}');
    
    // 2. Get the lab ID from the URL (e.g., ?id=ABT:10)
    const urlParams = new URLSearchParams(window.location.search);
    const labId = urlParams.get('id');

    if (!labId) return; 

    try {
        // 3. Fetch the catalog to check this specific lab's status
        const response = await fetch('/api/labs/catalog');
        const labs = await response.json();
        const currentLab = labs.find(lab => lab.experimentCode === labId);

        // 4. The Lock Logic: If the lab is premium AND the user is not, kick them out
        if (currentLab && currentLab.isPremium && !currentUser.isPremium) {
            alert("Access Denied: This is a Premium Virtual Lab. Redirecting to the laboratory hub.");
            window.location.href = 'labs.html';
        }
    } catch (error) {
        console.error("Security check failed to connect to database:", error);
    }
});