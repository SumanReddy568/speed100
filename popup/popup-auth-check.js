// Login is optional: the popup always loads. If the user is signed in, show
// their email + logout link; otherwise feedback/analytics run as anonymous.
document.addEventListener('DOMContentLoaded', () => {
    const auth = window.AuthModule;
    if (!auth || !auth.isAuthenticated()) return;

    const userEmail = auth.getStoredEmail();
    const userInfoDiv = document.getElementById('user-info');
    const userEmailDisplay = document.getElementById('user-email-display');
    if (userEmail && userInfoDiv && userEmailDisplay) {
        userEmailDisplay.textContent = userEmail;
        userInfoDiv.style.display = 'flex';
    }
});
