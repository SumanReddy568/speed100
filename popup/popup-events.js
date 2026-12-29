/**
 * Event Handlers and Listeners
 * Handles user interactions, messaging, and tab navigation
 *
 * Feedback logic is delegated to window.FeedbackService (popup-feedback-service.js).
 */

window.PopupEvents = {
  initialize() {
    this.setupSpeedTestHandlers();
    this.setupSettingsHandlers();
    this.setupLoadTestHandlers();
    this.setupTabs();
    this.setupMessageListener();
    this.setupRateUsHandler();
    this.setupModalCloseHandlers();
    this.setupFeedbackHandlers();
    this.checkFeedbackStatus();
  },

  async checkFeedbackStatus() {
    return window.FeedbackService.checkFeedbackStatus();
  },

  setupFeedbackHandlers() {
    return window.FeedbackService.setupFeedbackHandlers();
  },

  handleRatingClick(rating, promptText) {
    return window.FeedbackService.handleRatingClick(rating, promptText);
  },

  setupSpeedTestHandlers() {
    const { elements, state } = window.PopupApp;
    elements.runTestBtn.addEventListener("click", async () => {
      console.log("Speed test button clicked");

      // Check feedback status before allowing test
      const canRunTest = await this.checkCanRunTest();
      console.log("Can run test:", canRunTest);

      if (!canRunTest) {
        console.log("Test blocked - feedback required");
        elements.testStatus.textContent =
          "Please rate your previous experience before running another test.";
        elements.testStatus.style.color = "#dc3545";
        // Show feedback rating if it's hidden
        elements.feedbackRatingContainer.style.display = "block";
        return;
      }

      console.log("Test allowed - starting speed test");
      if (window.Analytics?.trackSpeedTest) window.Analytics.trackSpeedTest();

      elements.testStatus.textContent = "Starting test...";
      elements.testStatus.style.color = "#a6a39a";
      elements.runTestBtn.disabled = true;
      elements.runTestBtn.textContent = "Testing...";

      // Initial UI update for testing state
      window.PopupNetwork.updateInfo({
        ...state.networkInfoCache,
        status: "testing",
        ipAddress: "Testing...",
        dns: "Testing...",
        latency: "Testing...",
        isp: "Testing...",
        ping: "...",
        jitter: "...",
        packetLoss: "...",
      });

      chrome.runtime.sendMessage({ type: "runTest" }, (response) => {
        setTimeout(() => {
          elements.runTestBtn.disabled = false;
          elements.runTestBtn.textContent = "Run Speed Test";
          if (response && response.error) {
            window.PopupNetwork.updateInfo(state.networkInfoCache);
          } else {
            console.log("Test completed successfully");
            // Count completed tests; the feedback prompt appears once enough have run.
            chrome.storage.local.get("testsRun", ({ testsRun = 0 }) => {
              chrome.storage.local.set({ testsRun: testsRun + 1 }, () =>
                this.checkFeedbackStatus(),
              );
            });

            elements.testStatus.style.color = "#4285f4";
          }
        }, 15000);
      });
    });
  },

  async checkCanRunTest() {
    return window.FeedbackService.checkCanRunTest();
  },

  setupSettingsHandlers() {
    const { elements } = window.PopupApp;

    elements.settingsIcon.addEventListener("click", () => {
      elements.settingsModal.style.display = "block";
      this.loadDataUsageSettings();
    });

    elements.saveSettings.addEventListener("click", async () => {
      const interval = elements.testInterval.value;
      const apiKey = elements.openRouterApiKeyInput
        ? elements.openRouterApiKeyInput.value.trim()
        : "";
      const llmModel = elements.llmModelInput
        ? elements.llmModelInput.value.trim()
        : "";

      const pauseOnMetered = elements.pauseOnMetered
        ? elements.pauseOnMetered.checked
        : true;
      const monthlyDataCapMB = elements.monthlyDataCap
        ? Math.max(0, parseInt(elements.monthlyDataCap.value, 10) || 0)
        : 0;
      const speedAlertThresholdMbps = elements.speedAlertThreshold
        ? Math.max(0, parseFloat(elements.speedAlertThreshold.value) || 0)
        : 0;

      const storagePromises = [
        chrome.storage.sync.set({ testInterval: interval }),
        chrome.storage.sync.set({
          pauseOnMetered,
          monthlyDataCapMB,
          speedAlertThresholdMbps,
        }),
      ];

      if (elements.openRouterApiKeyInput) {
        if (apiKey)
          storagePromises.push(
            chrome.storage.local.set({ openRouterApiKey: apiKey }),
          );
        else
          storagePromises.push(chrome.storage.local.remove("openRouterApiKey"));
      }

      if (elements.llmModelInput) {
        if (llmModel) {
          storagePromises.push(chrome.storage.local.set({ llmModel }));
          storagePromises.push(chrome.storage.sync.set({ llmModel }));
        } else {
          storagePromises.push(chrome.storage.local.remove("llmModel"));
          storagePromises.push(chrome.storage.sync.remove("llmModel"));
        }
      }

      try {
        await Promise.all(storagePromises);
        chrome.alarms.clear("nextSpeedTest");
        if (interval !== "0") {
          chrome.alarms.create("nextSpeedTest", {
            periodInMinutes: parseInt(interval, 10),
          });
        }
        elements.settingsModal.style.display = "none";
      } catch (error) {
        console.error("Failed to save settings:", error);
      }
    });

    window.addEventListener("click", (event) => {
      if (event.target === elements.settingsModal)
        elements.settingsModal.style.display = "none";
      if (
        event.target === elements.loadTestModal &&
        !window.PopupApp.state.isLoadTestRunning
      ) {
        elements.loadTestModal.style.display = "none";
      }
    });
  },

  // Populate the metered-guard / data-cap controls and the usage readout.
  loadDataUsageSettings() {
    const { elements } = window.PopupApp;

    chrome.storage.sync.get(
      [
        "testInterval",
        "pauseOnMetered",
        "monthlyDataCapMB",
        "speedAlertThresholdMbps",
      ],
      (result) => {
        if (elements.testInterval && result.testInterval) {
          elements.testInterval.value = result.testInterval;
        }
        if (elements.pauseOnMetered) {
          elements.pauseOnMetered.checked = result.pauseOnMetered !== false;
        }
        if (elements.monthlyDataCap) {
          elements.monthlyDataCap.value = result.monthlyDataCapMB || 0;
        }
        if (elements.speedAlertThreshold) {
          elements.speedAlertThreshold.value =
            result.speedAlertThresholdMbps || 0;
        }
      },
    );

    if (!elements.dataUsageDisplay) return;
    chrome.runtime.sendMessage({ type: "getDataUsage" }, (info) => {
      if (chrome.runtime.lastError || !info) {
        elements.dataUsageDisplay.textContent = "–";
        return;
      }
      const usedMB = info.bytes / (1024 * 1024);
      const used =
        usedMB >= 1024
          ? `${(usedMB / 1024).toFixed(2)} GB`
          : `${usedMB.toFixed(0)} MB`;
      const cap = info.monthlyDataCapMB
        ? ` of ${info.monthlyDataCapMB} MB cap`
        : "";
      const metered = info.isMetered ? " · metered connection detected" : "";
      elements.dataUsageDisplay.textContent = `${used}${cap}${metered}`;
    });
  },

  setupLoadTestHandlers() {
    const { elements, state } = window.PopupApp;

    elements.runLoadTestBtn.addEventListener("click", () => {
      if (!state.isLoadTestRunning) {
        elements.loadTestModal.style.display = "block";
        elements.startLoadTest.textContent = "Start Load Test";
        elements.progressFill.style.width = "0";
        elements.loadTestStatus.textContent = "";
      }
    });

    elements.startLoadTest.addEventListener("click", async () => {
      if (state.isLoadTestRunning) return;

      if (window.Analytics?.trackLoadTest) window.Analytics.trackLoadTest();

      const fileSizeMB = parseInt(elements.loadSizeSelect.value, 10);
      const speedTest = new window.SpeedTest();

      state.isLoadTestRunning = true;
      elements.startLoadTest.disabled = true;
      elements.startLoadTest.textContent = "Testing...";
      elements.runTestBtn.disabled = true;
      elements.runLoadTestBtn.disabled = true;
      document.body.classList.add("test-running");

      try {
        const result = await speedTest.runLoadTest(fileSizeMB, (progress) => {
          elements.progressFill.style.width = `${progress.progress * 100}%`;
          window.PopupSpeedometer.update("download", progress.speedMbps);
          elements.loadTestStatus.textContent =
            `Speed: ${progress.speedMbps.toFixed(2)} Mbps | ` +
            `${(progress.bytesReceived / 1024 / 1024).toFixed(0)}MB of ${fileSizeMB}MB | ` +
            `Time: ${progress.elapsedSeconds.toFixed(1)}s`;
        });

        if (result.success) {
          const historyEntry = {
            timestamp: Date.now(),
            fileSizeMB,
            averageSpeedMbps: result.averageSpeedMbps,
            totalTime: result.totalTime,
          };
          state.loadTestHistory.unshift(historyEntry);
          state.loadTestHistory = state.loadTestHistory.slice(0, 3);
          chrome.storage.local.set({ loadTestHistory: state.loadTestHistory });
          window.PopupCharts.updateLoadHistory();
          elements.loadTestStatus.textContent =
            `Complete! Average Speed: ${result.averageSpeedMbps.toFixed(2)} Mbps | ` +
            `Total Time: ${result.totalTime.toFixed(1)}s`;
        } else {
          elements.loadTestStatus.textContent = `Error: ${result.error}`;
        }
      } catch (error) {
        elements.loadTestStatus.textContent = `Error: ${error.message}`;
      } finally {
        state.isLoadTestRunning = false;
        elements.startLoadTest.disabled = false;
        elements.startLoadTest.textContent = "Start Load Test";
        elements.runTestBtn.disabled = false;
        elements.runLoadTestBtn.disabled = false;
        document.body.classList.remove("test-running");
        setTimeout(() => window.PopupSpeedometer.update("download", 0), 2000);
      }
    });
  },

  setupTabs() {
    // Refresh data-heavy views when they're opened (they were refreshed on expand before).
    const onOpen = {
      history: () => {
        window.PopupCharts.updateHistoryGraph();
        window.PopupCharts.updateLoadHistory();
      },
      insights: () => window.PopupAI.updateContent(),
    };
    const items = document.querySelectorAll(".bottom-nav .nav-item");
    items.forEach((item) => {
      item.addEventListener("click", () => {
        const tab = item.dataset.tab;
        items.forEach((i) => {
          i.classList.toggle("active", i === item);
          i.setAttribute("aria-selected", i === item);
        });
        document.querySelectorAll(".tab-view").forEach((view) => {
          view.classList.toggle("active", view.dataset.view === tab);
        });
        document.querySelector(".tab-views").scrollTop = 0;
        if (onOpen[tab]) requestAnimationFrame(onOpen[tab]);
      });
    });
  },

  setupMessageListener() {
    const { state, elements } = window.PopupApp;
    chrome.runtime.onMessage.addListener((request) => {
      if (request.type === "speedUpdate") {
        if (request.error) {
          elements.testStatus.textContent = request.error;
          window.PopupSpeedometer.update("download", 0);
          window.PopupSpeedometer.update("upload", 0);
          window.PopupNetwork.updateInfo({
            ...state.networkInfoCache,
            status: "error",
            error: request.error,
          });
        } else {
          const downloadSpeedMbps = (request.downloadSpeed || 0) / 1000000;
          const uploadSpeedMbps = (request.uploadSpeed || 0) / 1000000;
          window.PopupSpeedometer.animate("download", downloadSpeedMbps);
          window.PopupSpeedometer.animate("upload", uploadSpeedMbps);
          window.PopupNetwork.updateInfo(
            request.networkInfo || state.networkInfoCache,
          );
          elements.testStatus.textContent =
            "Last test: " + new Date().toLocaleTimeString();

          const historyItem = {
            downloadSpeed: request.downloadSpeed,
            uploadSpeed: request.uploadSpeed,
            timestamp: Date.now(),
          };
          state.speedTestHistory.unshift(historyItem);
          state.speedTestHistory = state.speedTestHistory.slice(0, 3);
          window.PopupCharts.updateHistoryGraph();
          chrome.storage.local.set({
            speedTestHistory: state.speedTestHistory,
          });
        }
      } else if (request.type === "testProgress") {
        const downloadMbps = (request.downloadSpeed || 0) / 1000000;
        const uploadMbps = (request.uploadSpeed || 0) / 1000000;
        window.PopupSpeedometer.update("download", downloadMbps);
        window.PopupSpeedometer.update("upload", uploadMbps);
        if (request.networkInfo || request.bloat !== undefined)
          window.PopupNetwork.updateInfo(request.networkInfo || { bloat: request.bloat });
        elements.testStatus.textContent = request.message || "Testing...";
      } else if (request.type === "testSkipped") {
        elements.testStatus.textContent = request.reason || "Automatic test skipped.";
        elements.testStatus.style.color = "#FFC107";
      }

      if (request.aiAnalysis) window.PopupAI.updateInsights(request.aiAnalysis);
    });
  },

  setupRateUsHandler() {
    const rateUsLink = document.querySelector(".rate-link");
    if (rateUsLink) {
      rateUsLink.addEventListener("click", () => {
        if (window.Analytics?.trackRateUsClick)
          window.Analytics.trackRateUsClick("settings");
      });
    }
  },

  setupModalCloseHandlers() {
    const { state } = window.PopupApp;
    document.querySelectorAll(".modal .close").forEach((closeBtn) => {
      closeBtn.addEventListener("click", () => {
        if (closeBtn.closest("#load-test-modal")) {
          if (!state.isLoadTestRunning) {
            closeBtn.closest(".modal").style.display = "none";
          }
        } else {
          closeBtn.closest(".modal").style.display = "none";
        }
      });
    });
  },
};
