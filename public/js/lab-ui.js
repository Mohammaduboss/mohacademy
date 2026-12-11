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

