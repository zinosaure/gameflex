package docker

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"

	"github.com/docker/docker/api/types"
	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/api/types/events"
	"github.com/docker/docker/api/types/filters"
	"github.com/docker/docker/api/types/image"
	"github.com/docker/docker/api/types/mount"
	"github.com/docker/docker/api/types/network"
	"github.com/docker/docker/client"
	"github.com/docker/docker/errdefs"
)

// Addons owns the containers created for one GameFlex installation.
type Addons struct {
	client  *client.Client
	network string
	stack   string
}

func NewAddons(docker *client.Client, networkName, stack string) *Addons {
	if networkName == "" {
		return nil
	}
	return &Addons{client: docker, network: networkName, stack: stack}
}

func (addons *Addons) name(id string) string {
	return addons.stack + "-addon-" + id
}

func (addons *Addons) Origin(id string) string {
	return "http://" + addons.name(id) + ":8080"
}

// Resolve uses a local image when available and otherwise pulls its explicit reference.
// The stored image ID fixes what gets started, even if a registry tag subsequently moves.
func (addons *Addons) Resolve(ctx context.Context, reference string) (string, error) {
	inspected, _, err := addons.client.ImageInspectWithRaw(ctx, reference)
	if !errdefs.IsNotFound(err) {
		return inspected.ID, err
	}
	pull, err := addons.client.ImagePull(ctx, reference, image.PullOptions{})
	if err != nil {
		return "", err
	}
	defer pull.Close()
	messages := json.NewDecoder(pull)
	for {
		var progress struct {
			Error string `json:"error"`
		}
		if err := messages.Decode(&progress); errors.Is(err, io.EOF) {
			break
		} else if err != nil {
			return "", err
		}
		if progress.Error != "" {
			return "", errors.New(progress.Error)
		}
	}
	inspected, _, err = addons.client.ImageInspectWithRaw(ctx, reference)
	return inspected.ID, err
}

func (addons *Addons) inspect(ctx context.Context, id string) (types.ContainerJSON, error) {
	current, err := addons.client.ContainerInspect(ctx, addons.name(id))
	if err != nil {
		return current, err
	}
	if current.Config == nil || current.Config.Labels["gameflex.addon"] != id ||
		current.Config.Labels["gameflex.addon.stack"] != addons.stack {
		return current, fmt.Errorf("container %s is not owned by this add-on manager", addons.name(id))
	}
	return current, nil
}

func (addons *Addons) Start(ctx context.Context, id, imageID string) error {
	current, err := addons.inspect(ctx, id)
	if err == nil {
		if current.Image != imageID {
			return errors.New("add-on container image differs from the installed image")
		}
		if current.State.Running {
			return nil
		}
		return addons.client.ContainerStart(ctx, current.ID, container.StartOptions{})
	}
	if !errdefs.IsNotFound(err) {
		return err
	}
	created, err := addons.client.ContainerCreate(ctx, &container.Config{
		Image: imageID,
		Labels: map[string]string{
			"gameflex.addon":       id,
			"gameflex.addon.stack": addons.stack,
		},
	}, &container.HostConfig{
		NetworkMode:   container.NetworkMode(addons.network),
		CapDrop:       []string{"ALL"},
		SecurityOpt:   []string{"no-new-privileges:true"},
		RestartPolicy: container.RestartPolicy{Name: "unless-stopped"},
		Mounts: []mount.Mount{{
			Type: mount.TypeVolume, Source: addons.name(id) + "-data", Target: "/data",
		}},
	}, &network.NetworkingConfig{EndpointsConfig: map[string]*network.EndpointSettings{
		addons.network: {Aliases: []string{addons.name(id)}},
	}}, nil, addons.name(id))
	if err != nil {
		return err
	}
	return addons.client.ContainerStart(ctx, created.ID, container.StartOptions{})
}

func (addons *Addons) Stop(ctx context.Context, id string) error {
	current, err := addons.inspect(ctx, id)
	if errdefs.IsNotFound(err) || err == nil && !current.State.Running {
		return nil
	}
	if err != nil {
		return err
	}
	timeout := 5
	return addons.client.ContainerStop(ctx, current.ID, container.StopOptions{Timeout: &timeout})
}

func (addons *Addons) Restart(ctx context.Context, id, imageID string) error {
	current, err := addons.inspect(ctx, id)
	if errdefs.IsNotFound(err) {
		return addons.Start(ctx, id, imageID)
	}
	if err != nil {
		return err
	}
	if current.Image != imageID {
		return errors.New("add-on container image differs from the installed image")
	}
	timeout := 5
	return addons.client.ContainerRestart(ctx, current.ID, container.StopOptions{Timeout: &timeout})
}

// WaitReady reads Docker health events when an image declares a health check.
// Start the event window before inspecting so a change between the two is replayed.
func (addons *Addons) WaitReady(waitContext context.Context, identifier string) error {
	eventWindowStart := time.Now().Format(time.RFC3339Nano)
	current, inspectionError := addons.inspect(waitContext, identifier)

	if inspectionError != nil {
		return fmt.Errorf("inspect add-on readiness: %w", inspectionError)
	}

	if current.State == nil || !current.State.Running {
		return errors.New("add-on container is stopped")
	}

	if current.State.Health == nil || current.State.Health.Status == "healthy" {
		return nil
	}
	eventFilters := filters.NewArgs(
		filters.Arg("type", string(events.ContainerEventType)),
		filters.Arg("container", current.ID),
	)
	messages, failures := addons.client.Events(waitContext, events.ListOptions{Since: eventWindowStart, Filters: eventFilters})

	for {
		select {
		case <-waitContext.Done():
			return waitContext.Err()
		case failure, listening := <-failures:
			if !listening || failure == nil {
				return io.ErrUnexpectedEOF
			}

			return fmt.Errorf("listen for add-on health: %w", failure)
		case message, listening := <-messages:
			if !listening {
				return io.ErrUnexpectedEOF
			}

			switch string(message.Action) {
			case "health_status: healthy":
				return nil
			case string(events.ActionDie):
				return errors.New("add-on container exited before it was ready")
			}
		}
	}
}

func (addons *Addons) Remove(ctx context.Context, id string) error {
	current, err := addons.inspect(ctx, id)
	if errdefs.IsNotFound(err) {
		return nil
	}
	if err != nil {
		return err
	}
	return addons.client.ContainerRemove(ctx, current.ID, container.RemoveOptions{Force: true})
}

func (addons *Addons) Status(ctx context.Context, id string) string {
	current, err := addons.inspect(ctx, id)
	if errdefs.IsNotFound(err) {
		return "missing"
	}
	if err != nil || current.State == nil || strings.TrimSpace(current.State.Status) == "" {
		return "unavailable"
	}
	return current.State.Status
}
