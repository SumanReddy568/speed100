#!/bin/bash

# Configuration
EXTENSION_NAME="speed_tester"
MANIFEST_PATH="manifest.json"
HTML_PATH="./popup/popup.html"
CHANGELOG_PATH="CHANGELOG.md"

# Exit on error
set -e

# Function to increment version number
increment_version() {
  local version=$1
  local major=$(echo "$version" | cut -d. -f1)
  local minor=$(echo "$version" | cut -d. -f2)
  local patch=$(echo "$version" | cut -d. -f3)
  
  patch=$((patch + 1))
  
  if [ "$patch" -gt 9 ]; then
    patch=0
    minor=$((minor + 1))
  fi
  
  if [ "$minor" -gt 9 ]; then
    minor=0
    major=$((major + 1))
  fi
  
  echo "$major.$minor.$patch"
}

# Get current commit message (excluding [skip ci] if present)
# Use %s for the subject line and trim with sed instead of xargs, since xargs
# treats quotes specially and chokes on apostrophes (e.g. "don't").
COMMIT_MESSAGE=$(git log -1 --pretty=%s | sed 's/\[skip ci\]//g' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')

# Update version in manifest
CURRENT_VERSION=$(jq -r '.version' "$MANIFEST_PATH")
NEW_VERSION=$(increment_version "$CURRENT_VERSION")

# Update manifest version
jq --arg new_version "$NEW_VERSION" '.version = $new_version' "$MANIFEST_PATH" > temp.json && mv temp.json "$MANIFEST_PATH"

# Update version in HTML file if it exists
if [ -f "$HTML_PATH" ]; then
 sed -i "s|<span id=\"app-version\">[0-9]\+\.[0-9]\+\.[0-9]\+</span>|<span id=\"app-version\">$NEW_VERSION</span>|g" "$HTML_PATH"
fi

# Update changelog
if [ ! -f "$CHANGELOG_PATH" ]; then
  echo "# Changelog" > "$CHANGELOG_PATH"
  echo "" >> "$CHANGELOG_PATH"
  echo "All notable changes to this project will be documented in this file." >> "$CHANGELOG_PATH"
  echo "" >> "$CHANGELOG_PATH"
fi

# Add new version entry to changelog
{
  echo "## [$NEW_VERSION] - $(date +%Y-%m-%d)"
  echo "- $COMMIT_MESSAGE"
  echo ""
  cat "$CHANGELOG_PATH"
} > temp_changelog.md && mv temp_changelog.md "$CHANGELOG_PATH"

# Create extensions directory and version directory
EXTENSIONS_DIR="extensions"
VERSION_DIR="$EXTENSIONS_DIR/v$NEW_VERSION"
mkdir -p "$VERSION_DIR"

# Set zip file path in version directory
ZIP_FILE="$VERSION_DIR/$EXTENSION_NAME.zip"

# Remove old zip if exists
if [ -f "$ZIP_FILE" ]; then
  rm -f "$ZIP_FILE"
fi

# Create new zip file (excluding git and script files)
zip -r "$ZIP_FILE" * \
    -x "*.git*" \
    -x ".github/*" \
    -x "*.sh" \
    -x "$EXTENSIONS_DIR/*" \
    -x "catalyst-server/*" \
    -x "README.md" \
    -x "CHANGELOG.md" \
    -x "PRIVACY_POLICY.md"

# Notify open-api-worker of the new version. ADMIN_API_KEY = the worker's admin
# API key (GitHub secret; generate/rotate it at /admin/versions). A failure
# warns but never blocks the release.
echo "Notifying open-api-worker of new version $NEW_VERSION..."
if curl -fsS -X POST https://open-api-worker.sumanreddy568.workers.dev/api/latest-version \
     -H "Content-Type: application/json" \
     -H "Authorization: Bearer ${ADMIN_API_KEY}" \
     -d "{\"source\": \"speed100\", \"version\": \"$NEW_VERSION\", \"publish\": true}"; then
  echo "Notification sent."
else
  echo "::warning::Version publish to open-api-worker failed (is the ADMIN_API_KEY secret set?)"
fi

# Configure git
git config --global user.name "GitHub Actions"
git config --global user.email "actions@github.com"

# Stage and commit changes
git add -A
git commit -m "Auto-update: Version $NEW_VERSION [skip ci]" || echo "No changes to commit"
