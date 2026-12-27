package agent

import (
	"bufio"
	"errors"
	"fmt"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"
)

const Version = "0.2.3"

var serviceNamePattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9@_.:-]*$`)

type Config struct {
	ServerURL    string
	Token        string
	PollInterval time.Duration
	Services     []string
}

func LoadConfig() (Config, error) {
	fileValues, err := loadConfigFile()
	if err != nil {
		return Config{}, err
	}
	value := func(name string) string {
		if current, exists := os.LookupEnv(name); exists {
			return current
		}
		return fileValues[name]
	}
	config := Config{ServerURL: strings.TrimRight(strings.TrimSpace(value("MONITOR_AGENT_URL")), "/"),
		Token: strings.TrimSpace(value("MONITOR_AGENT_TOKEN")), PollInterval: time.Minute,
		Services: splitServices(value("MONITOR_AGENT_SERVICES"))}
	if intervalValue := strings.TrimSpace(value("MONITOR_AGENT_POLL_INTERVAL")); intervalValue != "" {
		interval, err := time.ParseDuration(intervalValue)
		if err != nil || interval < 10*time.Second {
			return Config{}, errors.New("MONITOR_AGENT_POLL_INTERVAL must be a duration of at least 10s")
		}
		config.PollInterval = interval
	}
	parsed, err := url.Parse(config.ServerURL)
	if err != nil || parsed.Host == "" || (parsed.Scheme != "https" && !isLoopbackHTTP(parsed)) {
		return Config{}, errors.New("MONITOR_AGENT_URL must use HTTPS (HTTP is allowed only for loopback)")
	}
	if len(config.Token) < 80 || !strings.HasPrefix(config.Token, "mona.") {
		return Config{}, errors.New("MONITOR_AGENT_TOKEN is missing or invalid")
	}
	return config, nil
}

func loadConfigFile() (map[string]string, error) {
	explicitPath := strings.TrimSpace(os.Getenv("MONITOR_AGENT_CONFIG_FILE"))
	path := explicitPath
	if path == "" {
		path = defaultConfigFile()
	}
	values := map[string]string{}
	if path == "" {
		return values, nil
	}
	file, err := os.Open(path)
	if errors.Is(err, os.ErrNotExist) && explicitPath == "" {
		return values, nil
	}
	if err != nil {
		return nil, fmt.Errorf("open configuration file: %w", err)
	}
	defer file.Close()
	allowed := map[string]bool{
		"MONITOR_AGENT_URL": true, "MONITOR_AGENT_TOKEN": true,
		"MONITOR_AGENT_POLL_INTERVAL": true, "MONITOR_AGENT_SERVICES": true,
	}
	scanner := bufio.NewScanner(file)
	scanner.Buffer(make([]byte, 4096), 16*1024)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		name, current, found := strings.Cut(line, "=")
		name = strings.TrimSpace(name)
		if !found || !allowed[name] || strings.ContainsRune(current, '\x00') {
			return nil, errors.New("configuration file contains an invalid entry")
		}
		values[name] = strings.TrimSpace(current)
	}
	if err := scanner.Err(); err != nil {
		return nil, fmt.Errorf("read configuration file: %w", err)
	}
	return values, nil
}

func isLoopbackHTTP(value *url.URL) bool {
	return value.Scheme == "http" && (value.Hostname() == "127.0.0.1" || value.Hostname() == "localhost" || value.Hostname() == "::1")
}

func splitServices(value string) []string {
	seen := map[string]bool{}
	result := make([]string, 0)
	for _, item := range strings.Split(value, ",") {
		name := strings.TrimSpace(item)
		if len(name) <= 160 && serviceNamePattern.MatchString(name) && !seen[name] {
			seen[name] = true
			result = append(result, name)
		}
		if len(result) == 64 {
			break
		}
	}
	return result
}
